"""The highest GPU memory use while something runs (NX-1305)."""

import asyncio
import contextlib
import logging
import subprocess
from types import TracebackType

logger = logging.getLogger("nexus.hub.nightly")

# One nvidia-smi that reports four times a second, instead of a new one each time.
COMMAND = (
    "nvidia-smi",
    "--query-gpu=memory.used",
    "--format=csv,noheader,nounits",
    "--loop-ms=250",
)


class VramMeter:
    """`async with VramMeter() as meter: ...`, then meter.peak_mb. None without an NVIDIA GPU.

    It is the whole GPU, so Windows' own few hundred MB count too: what must stay below 6 GB.
    """

    def __init__(self) -> None:
        self.peak_mb: int | None = None
        self._process: asyncio.subprocess.Process | None = None
        self._reader: asyncio.Task[None] | None = None

    async def _read(self, stream: asyncio.StreamReader) -> None:
        while line := await stream.readline():
            with contextlib.suppress(ValueError):
                self.peak_mb = max(self.peak_mb or 0, int(line))

    async def __aenter__(self) -> "VramMeter":
        try:
            self._process = await asyncio.create_subprocess_exec(
                *COMMAND,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except (OSError, NotImplementedError):
            logger.info("No nvidia-smi: the batch runs without measuring the GPU memory")
        else:
            assert self._process.stdout is not None
            self._reader = asyncio.create_task(self._read(self._process.stdout))
        return self

    async def __aexit__(
        self,
        _kind: type[BaseException] | None,
        _error: BaseException | None,
        _trace: TracebackType | None,
    ) -> None:
        if self._process is None or self._reader is None:
            return
        with contextlib.suppress(ProcessLookupError):
            self._process.terminate()
        await self._process.wait()
        await self._reader
