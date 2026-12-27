"""REST endpoints of the reports (NX-1401, NX-1402)."""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from hub.devices.api import errors
from hub.reports.models import DailyReport, WeeklyReport
from hub.security.auth import Caller, require_controller

router = APIRouter(prefix="/reports", tags=["reports"])

Controller = Annotated[Caller, Depends(require_controller)]


@router.get("/daily", response_model=DailyReport, responses=errors(401, 403, 404))
async def daily_report(
    request: Request, _caller: Controller, day: Annotated[date, Query(alias="date")]
) -> DailyReport:
    """One day: calories, spending, sleep and check-ins, with a sentence by the brain."""
    today = date.today()
    if day > today:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That day has not happened yet")
    return await request.app.state.reports.daily(day, today)


@router.get("/weekly", response_model=WeeklyReport, responses=errors(401, 403, 404, 422))
async def weekly_report(
    request: Request,
    _caller: Controller,
    week_start: Annotated[date, Query(description="A Monday")],
) -> WeeklyReport:
    """Seven days from Monday, and how each routine went."""
    if week_start.weekday() != 0:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "A week starts on a Monday")
    report = await request.app.state.reports.weekly(week_start, date.today())
    if report is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Nothing was logged in that week")
    return report
