"""What the last runs of the batch did, in SQLite."""

from sqlalchemy import Engine
from sqlmodel import Session, col, select

from hub.database import BatchRunRecord
from hub.nightly.models import BatchRun


class RunStore:
    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def add(self, run: BatchRun) -> None:
        with Session(self.engine) as session:
            session.add(BatchRunRecord(started_at=run.started_at, run_json=run.model_dump_json()))
            session.commit()

    def latest(self, limit: int) -> list[BatchRun]:
        with Session(self.engine) as session:
            query = select(BatchRunRecord).order_by(col(BatchRunRecord.started_at).desc())
            records = session.exec(query.limit(limit)).all()
            return [BatchRun.model_validate_json(record.run_json) for record in records]
