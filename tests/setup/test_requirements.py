"""constraints.txt must agree with what the requirements files ask for, or no new computer can install."""

import re

from hub.config import REPO_ROOT

PINNED = re.compile(r"^([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?==(\S+)", re.MULTILINE)


def pins(name: str) -> dict[str, str]:
    text = (REPO_ROOT / name).read_text(encoding="utf-8")
    return {re.sub(r"[-_.]+", "-", n).lower(): version for n, version in PINNED.findall(text)}


def test_the_exact_versions_agree() -> None:
    exact = pins("constraints.txt")
    for file in ("requirements-agent.txt", "requirements.txt", "requirements-ai.txt"):
        for package, version in pins(file).items():
            assert exact.get(package) == version, f"{package} in {file}"
