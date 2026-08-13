from fastapi import APIRouter, HTTPException, Query, UploadFile, File
from typing import Any, Optional
import io
import pandas as pd

router = APIRouter(prefix="/api/customers", tags=["customers"])

_app_data = None

def set_app_data(data):
    global _app_data
    _app_data = data


@router.get("")
def list_customers(
    search: Optional[str] = Query(None, description="Filter by phone number or user_id prefix"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
) -> Any:
    """Paginated, searchable list of cohort customers."""
    if _app_data is None:
        return {"error": "Data not loaded"}

    su = _app_data.smartphone_users.copy()
    preds = _app_data.model_predictions[["user_id", "prob_growth", "predicted", "actual"]]
    tgts = _app_data.targets[["user_id", "segment", "suggested_action"]]

    merged = su.merge(preds, on="user_id", how="left").merge(tgts, on="user_id", how="left")

    if search:
        s = search.strip().lower()
        mask = (
            merged["user_id"].str.lower().str.contains(s, na=False) |
            merged["phone_number"].astype(str).str.contains(s, na=False)
        )
        merged = merged[mask]

    total = len(merged)
    start = (page - 1) * page_size
    end = start + page_size
    page_df = merged.iloc[start:end]

    customers = []
    for _, row in page_df.iterrows():
        prob = row.get("prob_growth")
        customers.append({
            "user_id": row["user_id"],
            "phone_number": int(row["phone_number"]),
            "segment": row.get("segment"),
            "prob_growth": round(float(prob), 4) if pd.notna(prob) else None,
            "predicted": int(row["predicted"]) if pd.notna(row.get("predicted")) else None,
            "actual": int(row["actual"]) if pd.notna(row.get("actual")) else None,
            "suggested_action": row.get("suggested_action"),
            "region": row.get("region"),
            "age_band": row.get("age_band"),
        })

    return {"total": total, "page": page, "page_size": page_size, "customers": customers}


@router.get("/autocomplete")
def autocomplete(q: str = Query("", min_length=1)) -> Any:
    """Return up to 10 matching user_ids / phone numbers for the search box."""
    if _app_data is None:
        return []
    q = q.strip().lower()

    # Search cohort customers first
    su = _app_data.smartphone_users
    su_mask = (
        su["user_id"].str.lower().str.startswith(q) |
        su["phone_number"].astype(str).str.startswith(q)
    )
    su_matches = su[su_mask][["user_id", "phone_number"]]

    # Also search non-cohort customers from master data
    all_c = _app_data.customers
    cust_mask = (
        all_c["user_id"].str.lower().str.startswith(q) |
        all_c["phone_number"].astype(str).str.startswith(q)
    )
    cust_matches = all_c[cust_mask][["user_id", "phone_number"]]

    combined = pd.concat([su_matches, cust_matches]).drop_duplicates(subset=["user_id"]).head(10)
    return [
        {"user_id": r["user_id"], "phone_number": int(r["phone_number"])}
        for _, r in combined.iterrows()
    ]


@router.post("/batch")
async def batch_lookup(file: UploadFile = File(...)) -> Any:
    """Bulk customer lookup from CSV upload. Returns summary records (no usage series)."""
    if _app_data is None:
        return {"error": "Data not loaded"}

    content = await file.read()
    try:
        df = pd.read_csv(io.BytesIO(content), dtype=str)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid CSV: {e}")

    id_col = next(
        (c for c in df.columns if c.strip().lower() in
         {"user_id", "phone_number", "id", "customer_id", "phone"}),
        df.columns[0]
    )
    ids = df[id_col].astype(str).str.strip().tolist()

    su = _app_data.smartphone_users
    preds = _app_data.model_predictions[["user_id", "prob_growth", "predicted", "actual"]]
    tgts = _app_data.targets[["user_id", "segment", "suggested_action", "offer_type"]]
    cust = _app_data.customers

    results = []
    for raw_id in ids:
        user_id = raw_id
        if not raw_id.startswith("+"):
            user_id = "+" + raw_id

        row = su[su["user_id"] == user_id]
        if row.empty:
            cust_match = cust[cust["phone_number"].astype(str) == raw_id]
            if not cust_match.empty:
                user_id = cust_match.iloc[0]["user_id"]
                row = su[su["user_id"] == user_id]

        if row.empty:
            cust_match = cust[cust["user_id"] == user_id]
            if not cust_match.empty:
                c = cust_match.iloc[0]
                results.append({
                    "user_id": user_id,
                    "phone_number": int(c["phone_number"]),
                    "segment": None,
                    "prob_growth": None,
                    "suggested_action": None,
                    "offer_type": None,
                    "upgrade_date": str(c["upgrade_date"]) if pd.notna(c.get("upgrade_date")) else None,
                    "in_cohort": False,
                    "found": True,
                })
            else:
                results.append({"user_id": raw_id, "found": False})
            continue

        r = row.iloc[0]
        pred_row = preds[preds["user_id"] == user_id]
        tgt_row = tgts[tgts["user_id"] == user_id]

        results.append({
            "user_id": user_id,
            "phone_number": int(r["phone_number"]),
            "segment": str(tgt_row["segment"].iloc[0]) if not tgt_row.empty else None,
            "prob_growth": round(float(pred_row["prob_growth"].iloc[0]), 4) if not pred_row.empty else None,
            "suggested_action": str(tgt_row["suggested_action"].iloc[0]) if not tgt_row.empty else None,
            "offer_type": str(tgt_row["offer_type"].iloc[0]) if not tgt_row.empty else None,
            "data_before_upgrade": round(float(r["data_before_upgrade"]), 2) if pd.notna(r.get("data_before_upgrade")) else None,
            "data_after_upgrade": round(float(r["data_after_upgrade"]), 2) if pd.notna(r.get("data_after_upgrade")) else None,
            "upgrade_date": str(r["upgrade_date"]) if pd.notna(r.get("upgrade_date")) else None,
            "in_cohort": True,
            "found": True,
        })

    return {
        "total": len(results),
        "found": sum(1 for r in results if r.get("found")),
        "not_found": sum(1 for r in results if not r.get("found")),
        "results": results,
    }


@router.get("/{user_id}")
def get_customer(
    user_id: str,
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
) -> Any:
    """Full profile for one customer including usage time series and recharges."""
    if _app_data is None:
        return {"error": "Data not loaded"}

    from data_loader import build_customer_detail
    detail = build_customer_detail(_app_data, user_id, date_from=date_from, date_to=date_to)
    if detail is None:
        raise HTTPException(status_code=404, detail=f"Customer '{user_id}' not found")
    return detail
