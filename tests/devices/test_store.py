"""Tests for the SQLite tables (hub/database.py) and their queries (hub/devices/store.py)."""

from datetime import timedelta
from pathlib import Path

import pytest
from sqlalchemy import inspect

from hub.config import REPO_ROOT
from hub.database import resolve_database_url, utc_now
from hub.devices.protocol import StatusReport
from hub.devices.store import DeviceExists, Store, received_at, report_of


def test_creates_the_three_tables_in_the_configured_file(store: Store, tmp_path: Path) -> None:
    tables = set(inspect(store.engine).get_table_names())

    assert {"devices", "status", "actions_log"} <= tables
    assert (tmp_path / "nexus.db").exists()


def test_relative_sqlite_paths_start_at_the_repo_root() -> None:
    url = resolve_database_url("sqlite:///./data/nexus.db")

    assert url == f"sqlite:///{(REPO_ROOT / 'data' / 'nexus.db').resolve().as_posix()}"
    assert resolve_database_url("sqlite:///:memory:") == "sqlite:///:memory:"
    assert resolve_database_url("postgresql://u:p@host/db") == "postgresql://u:p@host/db"


def test_the_database_keeps_a_hash_not_the_token(store: Store) -> None:
    token = store.register_device("yoga", "laptop")

    device = store.get_device("yoga")
    assert device is not None
    assert token not in device.token_hash
    assert store.authenticate("yoga", token) is not None
    assert store.authenticate("yoga", "wrong") is None
    assert store.authenticate("legion", token) is None  # unknown device


def test_pairing_twice_needs_replace_and_cancels_the_old_token(store: Store) -> None:
    old = store.register_device("yoga", "laptop")
    with pytest.raises(DeviceExists):
        store.register_device("yoga", "laptop")

    new = store.register_device("yoga", "laptop", replace=True)

    assert store.authenticate("yoga", old) is None
    assert store.authenticate("yoga", new) is not None


def test_a_token_only_works_for_its_own_device(store: Store) -> None:
    yoga = store.register_device("yoga", "laptop")
    store.register_device("legion", "laptop")

    assert store.authenticate("legion", yoga) is None


def test_saves_reports_and_reads_the_latest(store: Store, report: StatusReport) -> None:
    store.register_device("yoga", "laptop")
    first = utc_now()
    store.save_status("yoga", report, first)
    newer = report.model_copy(update={"process_count": 99})
    store.save_status("yoga", newer, first + timedelta(seconds=5))

    latest = store.latest_status("yoga")
    assert latest is not None
    assert report_of(latest) == newer
    assert received_at(latest) == first + timedelta(seconds=5)
    assert latest.battery_percent == 80.0
    assert store.get_device("yoga").last_seen is not None  # type: ignore[union-attr]
    history = store.history("yoga", limit=10)
    assert [record.process_count for record in map(report_of, history)] == [99, 120]
    assert len(store.history("yoga", limit=1)) == 1


def test_a_removed_device_cannot_save_and_loses_its_history(
    store: Store, report: StatusReport
) -> None:
    token = store.register_device("yoga", "laptop")
    store.save_status("yoga", report, utc_now())

    assert store.remove_device("yoga")

    assert store.authenticate("yoga", token) is None
    assert store.latest_status("yoga") is None
    assert not store.save_status("yoga", report, utc_now())
    assert not store.remove_device("yoga")


def test_old_reports_are_deleted(store: Store, report: StatusReport) -> None:
    store.register_device("yoga", "laptop")
    now = utc_now()
    store.save_status("yoga", report, now - timedelta(hours=30))
    store.save_status("yoga", report, now - timedelta(hours=1))

    # Saving already cleaned up (at most every 10 minutes), so a manual run finds nothing.
    [kept] = store.history("yoga", limit=10)
    assert received_at(kept) == now - timedelta(hours=1)
    assert store.prune_status(now) == 0
    assert store.prune_status(now + timedelta(hours=24)) == 1


def test_audit_log_is_newest_first(store: Store) -> None:
    store.log("owner", "device.registered", "yoga", detail="kind laptop")
    store.log("yoga", "agent.connected", "yoga")

    entries = store.actions(limit=10)

    assert [entry.action for entry in entries] == ["agent.connected", "device.registered"]
    assert entries[1].detail == "kind laptop"
    assert entries[1].result == "ok"
