"""Every database read and write of the hub, in one place.

The methods are ordinary blocking functions. Async code calls them with asyncio.to_thread,
so a slow disk never freezes the hub's event loop.
"""

import logging
import threading
from datetime import datetime, timedelta

from sqlalchemy import Engine
from sqlmodel import Session, col, delete, select

from hub.config import Settings
from hub.database import (
    ActionLog,
    Device,
    PhoneStatusRecord,
    StatusRecord,
    as_utc,
    create_tables,
    make_engine,
    utc_now,
)
from hub.devices.protocol import DeviceReport, PhoneReport, StatusReport
from hub.security.tokens import hash_token, new_token, token_matches

logger = logging.getLogger("nexus.hub.store")

PRUNE_EVERY = timedelta(minutes=10)
# Left out of a brief audit log: they say nothing about what was done on a device.
NOT_IN_BRIEF = ("agent.connected", "agent.disconnected", "action.requested", "assistant.asked")


class DeviceExists(Exception):
    """A device with this id is already paired."""


class Store:
    def __init__(self, engine: Engine, retention: timedelta) -> None:
        self.engine = engine
        self.retention = retention
        self._last_prune = datetime.min.replace(tzinfo=utc_now().tzinfo)
        self._prune_lock = threading.Lock()

    @classmethod
    def from_settings(cls, settings: Settings) -> "Store":
        return cls(
            make_engine(settings.database_url),
            timedelta(hours=settings.status_retention_hours),
        )

    def create_tables(self) -> None:
        create_tables(self.engine)

    def _session(self) -> Session:
        # Rows stay readable after the session closes; the hub hands them to the API.
        return Session(self.engine, expire_on_commit=False)

    # ---- devices -------------------------------------------------------------

    def register_device(self, device_id: str, kind: str, replace: bool = False) -> str:
        """Pair a device and return its new token. The token is not stored anywhere.

        With replace=True an existing device gets a new token and the old one stops working.
        """
        token = new_token()
        with self._session() as session:
            device = session.get(Device, device_id)
            if device is not None and not replace:
                raise DeviceExists(device_id)
            if device is None:
                device = Device(id=device_id, kind=kind, token_hash="", created_at=utc_now())
            device.kind = kind
            device.token_hash = hash_token(token)
            session.add(device)
            session.commit()
        return token

    def remove_device(self, device_id: str) -> bool:
        """Delete a device and its status history. False if there was no such device."""
        with self._session() as session:
            device = session.get(Device, device_id)
            if device is None:
                return False
            session.exec(delete(StatusRecord).where(col(StatusRecord.device_id) == device_id))
            session.exec(
                delete(PhoneStatusRecord).where(col(PhoneStatusRecord.device_id) == device_id)
            )
            session.delete(device)
            session.commit()
        return True

    def get_device(self, device_id: str) -> Device | None:
        with self._session() as session:
            return session.get(Device, device_id)

    def list_devices(self) -> list[Device]:
        with self._session() as session:
            return list(session.exec(select(Device).order_by(col(Device.id))))

    def authenticate(self, device_id: str, token: str) -> Device | None:
        """The device if `token` is its current token, else None."""
        device = self.get_device(device_id)
        if device is None or not token_matches(token, device.token_hash):
            return None
        return device

    # ---- status --------------------------------------------------------------

    def save_report(self, device_id: str, report: DeviceReport, received_at: datetime) -> bool:
        """Store a laptop's or a phone's report. False if the device is gone."""
        if isinstance(report, PhoneReport):
            return self.save_phone_status(device_id, report, received_at)
        return self.save_status(device_id, report, received_at)

    def _touch(self, session: Session, device_id: str, received_at: datetime) -> bool:
        device = session.get(Device, device_id)
        if device is None:
            return False
        device.last_seen = received_at
        session.add(device)
        return True

    def save_status(self, device_id: str, report: StatusReport, received_at: datetime) -> bool:
        """Store one report and update the device's last_seen. False if the device is gone."""
        battery = report.system.battery
        with self._session() as session:
            if not self._touch(session, device_id, received_at):
                return False
            session.add(
                StatusRecord(
                    device_id=device_id,
                    received_at=received_at,
                    collected_at=report.collected_at,
                    cpu_percent=report.system.cpu_percent,
                    ram_percent=report.system.ram_percent,
                    disk_percent=report.system.disk_percent,
                    battery_percent=battery.percent if battery else None,
                    plugged_in=battery.plugged_in if battery else None,
                    report_json=report.model_dump_json(),
                )
            )
            session.commit()
        self._prune_now_and_then(received_at)
        return True

    def save_phone_status(self, device_id: str, report: PhoneReport, received_at: datetime) -> bool:
        """Store one phone report (Day 6). False if the device is gone."""
        battery, location = report.battery, report.location
        with self._session() as session:
            if not self._touch(session, device_id, received_at):
                return False
            session.add(
                PhoneStatusRecord(
                    device_id=device_id,
                    received_at=received_at,
                    collected_at=report.collected_at,
                    battery_percent=battery.percent if battery else None,
                    battery_state=battery.state if battery else None,
                    latitude=location.latitude if location else None,
                    longitude=location.longitude if location else None,
                    report_json=report.model_dump_json(),
                )
            )
            session.commit()
        self._prune_now_and_then(received_at)
        return True

    def latest_phone_status(self, device_id: str) -> PhoneStatusRecord | None:
        with self._session() as session:
            query = (
                select(PhoneStatusRecord)
                .where(col(PhoneStatusRecord.device_id) == device_id)
                .order_by(
                    col(PhoneStatusRecord.received_at).desc(), col(PhoneStatusRecord.id).desc()
                )
                .limit(1)
            )
            return session.exec(query).first()

    def latest_report(self, device_id: str) -> tuple[datetime, DeviceReport] | None:
        """The newest report of a device, laptop or phone, with when it arrived."""
        found: list[tuple[datetime, DeviceReport]] = []
        if (laptop := self.latest_status(device_id)) is not None:
            found.append((received_at(laptop), report_of(laptop)))
        if (phone := self.latest_phone_status(device_id)) is not None:
            found.append((as_utc(phone.received_at), phone_report_of(phone)))
        return max(found, key=lambda item: item[0]) if found else None

    def latest_status(self, device_id: str) -> StatusRecord | None:
        with self._session() as session:
            query = (
                select(StatusRecord)
                .where(col(StatusRecord.device_id) == device_id)
                .order_by(col(StatusRecord.received_at).desc(), col(StatusRecord.id).desc())
                .limit(1)
            )
            return session.exec(query).first()

    def history(self, device_id: str, limit: int) -> list[StatusRecord]:
        """The latest `limit` reports of a device, newest first."""
        with self._session() as session:
            query = (
                select(StatusRecord)
                .where(col(StatusRecord.device_id) == device_id)
                .order_by(col(StatusRecord.received_at).desc(), col(StatusRecord.id).desc())
                .limit(limit)
            )
            return list(session.exec(query))

    def prune_status(self, now: datetime) -> int:
        """Delete reports older than the retention time. Returns how many went."""
        cutoff = now - self.retention
        with self._session() as session:
            result = session.exec(
                delete(StatusRecord).where(col(StatusRecord.received_at) < cutoff)
            )
            phones = session.exec(
                delete(PhoneStatusRecord).where(col(PhoneStatusRecord.received_at) < cutoff)
            )
            session.commit()
            return (result.rowcount or 0) + (phones.rowcount or 0)

    def _prune_now_and_then(self, now: datetime) -> None:
        with self._prune_lock:
            if now - self._last_prune < PRUNE_EVERY:
                return
            self._last_prune = now
        removed = self.prune_status(now)
        if removed:
            logger.info("Deleted %d status reports older than %s", removed, self.retention)

    # ---- audit log ------------------------------------------------------------

    def log(
        self,
        actor: str,
        action: str,
        device_id: str | None = None,
        result: str = "ok",
        detail: str = "",
    ) -> None:
        """Add one line to the audit log."""
        entry = ActionLog(
            at=utc_now(),
            actor=actor[:40],
            action=action,
            device_id=device_id[:40] if device_id else None,
            result=result,
            detail=detail,
        )
        with self._session() as session:
            session.add(entry)
            session.commit()

    def actions(
        self, limit: int, before: int | None = None, brief: bool = False
    ) -> list[ActionLog]:
        """The latest audit-log entries, newest first; with `before`, only older ones."""
        query = select(ActionLog).order_by(col(ActionLog.id).desc()).limit(limit)
        if before is not None:
            query = query.where(col(ActionLog.id) < before)
        if brief:
            query = query.where(col(ActionLog.action).not_in(NOT_IN_BRIEF))
        with self._session() as session:
            return list(session.exec(query))


def report_of(record: StatusRecord) -> StatusReport:
    return StatusReport.model_validate_json(record.report_json)


def phone_report_of(record: PhoneStatusRecord) -> PhoneReport:
    return PhoneReport.model_validate_json(record.report_json)


def received_at(record: StatusRecord) -> datetime:
    return as_utc(record.received_at)
