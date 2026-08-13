from fastapi import APIRouter, Query
from typing import Any, Optional
import pandas as pd

router = APIRouter(prefix="/api/targets", tags=["targets"])

_app_data = None

def set_app_data(data):
    global _app_data
    _app_data = data


@router.get("")
def list_targets(
    segment: Optional[str] = Query(None, description="Filter by segment name"),
    sort_by: str = Query("prob_growth", description="Column to sort by"),
    sort_dir: str = Query("desc", pattern="^(asc|desc)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    upgrade_date_from: Optional[str] = Query(None, description="Filter upgraders from this date"),
    upgrade_date_to: Optional[str] = Query(None, description="Filter upgraders up to this date"),
) -> Any:
    """Campaign target list, filterable by segment, sortable, paginated."""
    if _app_data is None:
        return {"error": "Data not loaded"}

    df = _app_data.targets.copy()

    if upgrade_date_from or upgrade_date_to:
        if "upgrade_date" in df.columns:
            dates = pd.to_datetime(df["upgrade_date"], errors="coerce")
            if upgrade_date_from:
                df = df[(dates >= pd.Timestamp(upgrade_date_from)) | dates.isna()]
            if upgrade_date_to:
                df = df[(dates <= pd.Timestamp(upgrade_date_to)) | dates.isna()]

    if segment:
        df = df[df["segment"].str.lower() == segment.lower()]

    valid_sort = {"prob_growth", "priority_rank", "data_before_upgrade",
                  "data_after_upgrade", "phone_number", "upgrade_date"}
    if sort_by not in valid_sort:
        sort_by = "prob_growth"

    ascending = sort_dir == "asc"
    df = df.sort_values(sort_by, ascending=ascending)

    total = len(df)
    start = (page - 1) * page_size
    end = start + page_size
    page_df = df.iloc[start:end]

    records = []
    for _, row in page_df.iterrows():
        def _f(col, default=0.0):
            v = row.get(col, default)
            return round(float(v), 2) if v is not None and str(v) != "nan" else None
        records.append({
            "user_id":              row["user_id"],
            "phone_number":         int(row["phone_number"]),
            "segment":              row["segment"],
            "prob_growth":          round(float(row["prob_growth"]), 4),
            "priority_rank":        int(row["priority_rank"]),
            "suggested_action":     row["suggested_action"],
            "offer_type":           row["offer_type"],
            "needs_onboarding":     bool(row["needs_onboarding"]),
            "data_before_upgrade":  _f("data_before_upgrade"),
            "data_after_upgrade":   _f("data_after_upgrade"),
            "voice_traffic_before": _f("voice_traffic_before"),
            "voice_share_before":   _f("voice_share_before"),
            "tenure_days":          int(row["tenure_days"]) if "tenure_days" in row and pd.notna(row.get("tenure_days")) else None,
            "upgrade_date":         str(row["upgrade_date"]) if "upgrade_date" in row and pd.notna(row.get("upgrade_date")) else None,
            "transition_type":      str(row["transition_type"]) if "transition_type" in row and pd.notna(row.get("transition_type")) else None,
        })

    segments = _app_data.targets["segment"].unique().tolist()

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "segments": segments,
        "targets": records,
    }
