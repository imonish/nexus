"""The device tools' way into the hub, tied to one signed-in caller."""

import asyncio

from fastapi import HTTPException
from starlette.datastructures import State

from hub.devices.actions import read_processes, submit_action
from hub.devices.live import device_summaries
from hub.devices.protocol import ProcessInfo
from hub.schemas import ActionRequest, ActionResponse, DeviceSummary
from hub.security.auth import Caller
from mcp_servers.device import DeviceError


class HubDevices:
    """Implements DeviceBackend. Every action runs as the caller, through the same
    submit_action() as the app's buttons, so the same person must also confirm it."""

    def __init__(self, state: State, caller: Caller) -> None:
        self._state = state
        self._caller = caller
        self.scenes = list(state.scenes)
        self.results: list[ActionResponse] = []  # what the tools did, for the reply

    async def devices(self) -> list[DeviceSummary]:
        return await asyncio.to_thread(device_summaries, self._state.store, self._state.presence)

    async def processes(self, device_id: str) -> list[ProcessInfo]:
        try:
            return await read_processes(self._state, device_id)
        except HTTPException as exc:
            raise DeviceError(str(exc.detail)) from None

    async def act(self, device_id: str, request: ActionRequest) -> ActionResponse:
        try:
            result = await submit_action(self._state, self._caller, device_id, request)
        except HTTPException as exc:
            raise DeviceError(str(exc.detail)) from None
        self.results.append(result)
        return result
