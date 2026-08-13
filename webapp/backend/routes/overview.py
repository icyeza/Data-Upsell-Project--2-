from fastapi import APIRouter, Query
from typing import Any, Optional

router = APIRouter(prefix="/api/overview", tags=["overview"])

_app_data = None

def set_app_data(data):
    global _app_data
    _app_data = data


# Recomputing the whole payload costs ~60k rows of pandas work, and the date
# picker only ever produces a handful of distinct windows per session, so a
# tiny memo keeps repeat requests instant.
_cache: dict[tuple, Any] = {}


@router.get("/cohort")
def get_cohort_overview(
    date_from: Optional[str] = Query(None, description="Filter from this date (YYYY-MM-DD)"),
    date_to: Optional[str] = Query(None, description="Filter up to this date (YYYY-MM-DD)"),
) -> Any:
    """
    Aggregate stats for the active date window.

    The window clips usage/recharge events *and* narrows the upgrade cohort to
    customers who upgraded inside it, so every chart on the Insights tab
    responds to the picker.
    """
    if _app_data is None:
        return {"error": "Data not loaded"}

    key = (date_from or "", date_to or "")
    if key == ("", ""):
        return _app_data.cohort_overview
    if key in _cache:
        return _cache[key]

    from data_loader import _compute_cohort_overview
    result = _compute_cohort_overview(
        _app_data.smartphone_users,
        _app_data.model_predictions,
        _app_data.usage_daily,
        _app_data.customers,
        _app_data.recharges,
        date_from=date_from,
        date_to=date_to,
    )
    _cache[key] = result
    return result


@router.get("/real")
def get_real_overview(
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
) -> Any:
    if _app_data is None:
        return {"error": "Data not loaded"}
    return get_cohort_overview(date_from=date_from, date_to=date_to)
