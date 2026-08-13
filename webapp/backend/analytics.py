"""
analytics.py
============
Time-sliced aggregations for the Insights dashboard.

Every function here receives frames that have ALREADY been clipped to the
active date window, so the global date-range picker genuinely changes what
the charts show (see data_loader._compute_cohort_overview).

Device history note
-------------------
`customers.real_device_label` is a single label per customer, so it cannot by
itself say what a customer carried in March vs May. For the monthly views we
reconstruct the device timeline from the two columns that *are* dated:

    device(customer, month) = "Smartphone"           if upgrade_date <= month_end
                            = origin device          otherwise

where the origin device comes from `transition_type` (FP_to_SP -> FeaturePhone,
Basic_to_SP -> Basic) for upgraders and from `real_device_label` for everyone
else. Customers are only counted in months they were actually observed
(anchor_date .. last_date).
"""

from __future__ import annotations

import numpy as np
import pandas as pd

# Stable ordering so colours don't shuffle between months / reloads.
DEVICE_ORDER = ["Smartphone", "FeaturePhone", "Basic", "Modem", "Tablet", "Card", "M2M"]

NEVER = 999  # sentinel used by the pipeline for "never used data after upgrade"


# ──────────────────────────────────────────────────────────────────────────
# helpers
# ──────────────────────────────────────────────────────────────────────────

def month_span(start: pd.Timestamp, end: pd.Timestamp) -> list[pd.Period]:
    """Calendar months touched by [start, end]."""
    if start is None or end is None or pd.isna(start) or pd.isna(end) or end < start:
        return []
    return list(pd.period_range(start.to_period("M"), end.to_period("M"), freq="M"))


def month_label(p: pd.Period) -> str:
    return p.start_time.strftime("%b %Y")


def _order_devices(found: set[str]) -> list[str]:
    ordered = [d for d in DEVICE_ORDER if d in found]
    return ordered + sorted(found - set(ordered))


def _num(v, dec=2):
    if v is None or (isinstance(v, float) and (np.isnan(v) or np.isinf(v))):
        return 0.0
    return round(float(v), dec)


def _prep_customers(customers: pd.DataFrame) -> pd.DataFrame:
    c = customers.copy()
    c["_anchor"] = pd.to_datetime(c.get("anchor_date"), errors="coerce")
    c["_last"] = pd.to_datetime(c.get("last_date"), errors="coerce")
    c["_upgrade"] = pd.to_datetime(c.get("upgrade_date"), errors="coerce")

    tt = c["transition_type"] if "transition_type" in c.columns else pd.Series("", index=c.index)
    c["_origin"] = np.where(
        tt.eq("FP_to_SP"), "FeaturePhone",
        np.where(tt.eq("Basic_to_SP"), "Basic", c["real_device_label"]),
    )
    return c


# ──────────────────────────────────────────────────────────────────────────
# 1. Device mix per month  (the "histogram that changes with dates")
# ──────────────────────────────────────────────────────────────────────────

def device_mix_monthly(
    customers: pd.DataFrame,
    months: list[pd.Period],
    win_start: pd.Timestamp,
    win_end: pd.Timestamp,
) -> dict:
    c = _prep_customers(customers)
    rows: list[dict] = []
    found: set[str] = set()

    for p in months:
        ms = max(p.start_time, win_start)
        me = min(p.end_time, win_end)
        obs = c[(c["_anchor"] <= me) & (c["_last"] >= ms)]
        if obs.empty:
            rows.append({"month": str(p), "label": month_label(p), "total": 0})
            continue

        upgraded = obs["_upgrade"].notna() & (obs["_upgrade"] <= me)
        devices = pd.Series(np.where(upgraded, "Smartphone", obs["_origin"]))
        counts = devices.value_counts()
        found |= set(counts.index)

        row = {"month": str(p), "label": month_label(p), "total": int(counts.sum())}
        row.update({str(k): int(v) for k, v in counts.items()})
        rows.append(row)

    device_types = _order_devices(found)
    for row in rows:  # fill gaps so Recharts renders a zero bar, not a hole
        for d in device_types:
            row.setdefault(d, 0)

    return {"rows": rows, "device_types": device_types}


# ──────────────────────────────────────────────────────────────────────────
# 2. Device movement per month
# ──────────────────────────────────────────────────────────────────────────

def device_movement_monthly(
    customers: pd.DataFrame,
    months: list[pd.Period],
    win_start: pd.Timestamp,
    win_end: pd.Timestamp,
) -> dict:
    c = _prep_customers(customers)
    upg = c[c["_upgrade"].notna()].copy()
    tt = upg["transition_type"] if "transition_type" in upg.columns else pd.Series("", index=upg.index)

    rows: list[dict] = []
    net_rows: list[dict] = []
    running = 0

    for p in months:
        ms = max(p.start_time, win_start)
        me = min(p.end_time, win_end)
        in_month = upg[(upg["_upgrade"] >= ms) & (upg["_upgrade"] <= me)]
        types = in_month["transition_type"] if "transition_type" in in_month.columns else pd.Series(dtype=str)

        n_fp = int((types == "FP_to_SP").sum())
        n_basic = int((types == "Basic_to_SP").sum())
        total = len(in_month)
        running += total

        rows.append({
            "month": str(p),
            "label": month_label(p),
            "FeaturePhone to Smartphone": n_fp,
            "Basic to Smartphone": n_basic,
            "total": total,
            "cumulative": running,
        })
        net_rows.append({
            "month": str(p),
            "label": month_label(p),
            "Smartphone": total,
            "FeaturePhone": -n_fp,
            "Basic": -n_basic,
        })

    return {
        "rows": rows,
        "net_rows": net_rows,
        "transition_types": ["FeaturePhone to Smartphone", "Basic to Smartphone"],
        "total_moves": running,
        "peak_month": max(rows, key=lambda r: r["total"])["label"] if rows else None,
    }


# ──────────────────────────────────────────────────────────────────────────
# 3. Adoption window for new smartphone users
# ──────────────────────────────────────────────────────────────────────────

_BUCKETS = [
    ("Same day", 0, 0),
    ("1–3 days", 1, 3),
    ("4–7 days", 4, 7),
    ("8–14 days", 8, 14),
    ("15–30 days", 15, 30),
    ("31+ days", 31, NEVER - 1),
]


def adoption_window(upgraders: pd.DataFrame) -> dict:
    col = "time_to_first_data_use"
    n = len(upgraders)
    if n == 0 or col not in upgraders.columns:
        return {"buckets": [], "cumulative": [], "n": 0}

    t = pd.to_numeric(upgraders[col], errors="coerce").dropna()
    n = len(t)
    if n == 0:
        return {"buckets": [], "cumulative": [], "n": 0}

    adopters = t[t < NEVER]
    never = int((t >= NEVER).sum())

    buckets = [
        {"bucket": name, "count": int(((adopters >= lo) & (adopters <= hi)).sum()),
         "pct": _num(100 * ((adopters >= lo) & (adopters <= hi)).sum() / n, 1)}
        for name, lo, hi in _BUCKETS
    ]
    buckets.append({"bucket": "Never", "count": never, "pct": _num(100 * never / n, 1)})

    cumulative = [
        {"day": d, "pct_adopted": _num(100 * (adopters <= d).sum() / n, 1),
         "customers": int((adopters <= d).sum())}
        for d in range(0, 31)
    ]

    def _within(d):
        return _num(100 * (adopters <= d).sum() / n, 1)

    return {
        "buckets": buckets,
        "cumulative": cumulative,
        "n": n,
        "adopted": int(len(adopters)),
        "never": never,
        "median_days": _num(adopters.median(), 1) if len(adopters) else None,
        "pct_within_7": _within(7),
        "pct_within_14": _within(14),
        "pct_within_30": _within(30),
        "pct_same_day": _within(0),
    }


def window_comparison(
    usage: pd.DataFrame,
    recharges: pd.DataFrame,
    cohort_ids: set,
) -> dict:
    """Before-upgrade vs after-upgrade window, normalised per customer-day."""
    if "window" not in usage.columns or not cohort_ids:
        return {}

    u = usage[usage["user_id"].isin(cohort_ids)]
    r = recharges[recharges["user_id"].isin(cohort_ids)] if recharges is not None else pd.DataFrame()

    out = {}
    for w in ("before", "after"):
        sub = u[u["window"] == w]
        days = len(sub)
        if days == 0:
            out[w] = None
            continue
        rsub = r[r["window"] == w] if len(r) and "window" in r.columns else r.iloc[0:0]
        out[w] = {
            "customer_days":        days,
            "customers":            int(sub["user_id"].nunique()),
            "data_mb_per_day":      _num(sub["data_mb"].mean()),
            "voice_mins_per_day":   _num(sub["voice_mins"].mean()),
            "data_revenue_per_day": _num(sub["data_revenue"].mean()),
            "voice_revenue_per_day": _num(sub["voice_revenue"].mean()),
            "sms_revenue_per_day":  _num(sub["sms_revenue"].mean()) if "sms_revenue" in sub else 0.0,
            "active_data_day_pct":  _num(100 * (sub["data_mb"] > 0).mean(), 1),
            "recharge_per_day":     _num(rsub["amount_rwf"].sum() / days) if len(rsub) else 0.0,
            "recharge_count":       int(len(rsub)),
            "recharge_amount":      _num(rsub["amount_rwf"].sum(), 0) if len(rsub) else 0.0,
        }
    return out


# ──────────────────────────────────────────────────────────────────────────
# 4. Money & traffic per month  (recharges, revenue, active data users)
# ──────────────────────────────────────────────────────────────────────────

def monthly_money(
    usage: pd.DataFrame,
    recharges: pd.DataFrame,
    months: list[pd.Period],
) -> list[dict]:
    if usage.empty:
        return []

    u = usage.copy()
    u["_month"] = u["date"].dt.to_period("M")

    r = recharges.copy() if recharges is not None and len(recharges) else pd.DataFrame(columns=["date", "amount_rwf", "user_id"])
    if len(r):
        r["_month"] = r["date"].dt.to_period("M")

    rows = []
    for p in months:
        um = u[u["_month"] == p]
        rm = r[r["_month"] == p] if len(r) else r

        if um.empty:
            continue

        data_rev = float(um["data_revenue"].sum()) if "data_revenue" in um else 0.0
        voice_rev = float(um["voice_revenue"].sum()) if "voice_revenue" in um else 0.0
        sms_rev = float(um["sms_revenue"].sum()) if "sms_revenue" in um else 0.0
        total_rev = data_rev + voice_rev + sms_rev

        active_users = int(um["user_id"].nunique())
        data_users = int(um.loc[um["data_mb"] > 0, "user_id"].nunique())
        data_mb = float(um["data_mb"].sum())

        rows.append({
            "month":            str(p),
            "label":            month_label(p),
            "data_revenue":     _num(data_rev, 0),
            "voice_revenue":    _num(voice_rev, 0),
            "sms_revenue":      _num(sms_rev, 0),
            "total_revenue":    _num(total_rev, 0),
            "data_share_pct":   _num(100 * data_rev / total_rev, 1) if total_rev else 0.0,
            "data_mb":          _num(data_mb, 0),
            "data_gb":          _num(data_mb / 1024, 2),
            "voice_mins":       _num(um["voice_mins"].sum(), 0) if "voice_mins" in um else 0.0,
            "active_users":     active_users,
            "active_data_users": data_users,
            "data_user_pct":    _num(100 * data_users / active_users, 1) if active_users else 0.0,
            "mb_per_data_user": _num(data_mb / data_users, 1) if data_users else 0.0,
            "arpu":             _num(total_rev / active_users, 0) if active_users else 0.0,
            "recharge_count":   int(len(rm)),
            "recharge_amount":  _num(rm["amount_rwf"].sum(), 0) if len(rm) else 0.0,
            "recharge_users":   int(rm["user_id"].nunique()) if len(rm) else 0,
            "avg_recharge":     _num(rm["amount_rwf"].mean(), 0) if len(rm) else 0.0,
        })
    return rows


# ──────────────────────────────────────────────────────────────────────────
# 5. Device money — revenue / traffic / recharges by device type
# ──────────────────────────────────────────────────────────────────────────

def device_money(
    usage: pd.DataFrame,
    recharges: pd.DataFrame,
    customers: pd.DataFrame,
) -> list[dict]:
    if usage.empty or "real_device_label" not in customers.columns:
        return []

    label = customers.set_index("user_id")["real_device_label"]
    u = usage.copy()
    u["device"] = u["user_id"].map(label)
    u = u[u["device"].notna()]
    if u.empty:
        return []

    r = recharges.copy() if recharges is not None and len(recharges) else None
    if r is not None and len(r):
        r["device"] = r["user_id"].map(label)

    rows = []
    for device, g in u.groupby("device"):
        data_rev = float(g["data_revenue"].sum()) if "data_revenue" in g else 0.0
        voice_rev = float(g["voice_revenue"].sum()) if "voice_revenue" in g else 0.0
        sms_rev = float(g["sms_revenue"].sum()) if "sms_revenue" in g else 0.0
        total_rev = data_rev + voice_rev + sms_rev
        users = int(g["user_id"].nunique())
        data_users = int(g.loc[g["data_mb"] > 0, "user_id"].nunique())
        data_mb = float(g["data_mb"].sum())
        rg = r[r["device"] == device] if r is not None and len(r) else None

        rows.append({
            "device":            device,
            "users":             users,
            "data_revenue":      _num(data_rev, 0),
            "voice_revenue":     _num(voice_rev, 0),
            "sms_revenue":       _num(sms_rev, 0),
            "total_revenue":     _num(total_rev, 0),
            "revenue_per_user":  _num(total_rev / users, 0) if users else 0.0,
            "data_revenue_per_user": _num(data_rev / users, 0) if users else 0.0,
            "data_mb":           _num(data_mb, 0),
            "data_gb":           _num(data_mb / 1024, 2),
            "mb_per_user":       _num(data_mb / users, 1) if users else 0.0,
            "voice_mins":        _num(g["voice_mins"].sum(), 0) if "voice_mins" in g else 0.0,
            "active_data_users": data_users,
            "data_user_pct":     _num(100 * data_users / users, 1) if users else 0.0,
            "recharge_amount":   _num(rg["amount_rwf"].sum(), 0) if rg is not None and len(rg) else 0.0,
            "recharge_count":    int(len(rg)) if rg is not None else 0,
            "recharge_per_user": _num(rg["amount_rwf"].sum() / users, 0) if rg is not None and len(rg) and users else 0.0,
        })

    rows.sort(key=lambda x: x["total_revenue"], reverse=True)
    return rows


# ──────────────────────────────────────────────────────────────────────────
# 6. Adoption segments split by upgrade month (for the month-card filter)
# ──────────────────────────────────────────────────────────────────────────

SEGMENT_ORDER = ["Non-data user", "Low adopter", "High adopter"]


def segments_by_month(merged: pd.DataFrame, months: list[pd.Period]) -> list[dict]:
    """merged must carry `segment` and `upgrade_date` columns."""
    if merged.empty or "segment" not in merged.columns:
        return []

    m = merged.copy()
    m["_upgrade"] = pd.to_datetime(m.get("upgrade_date"), errors="coerce")
    m = m[m["_upgrade"].notna() & (m["segment"] != "Unknown")]
    if m.empty:
        return []
    m["_month"] = m["_upgrade"].dt.to_period("M")

    rows = []
    for p in months:
        sub = m[m["_month"] == p]
        counts = sub["segment"].value_counts()
        total = int(counts.sum())
        rows.append({
            "month": str(p),
            "label": month_label(p),
            "count": total,
            "segment_counts": [
                {"segment": s, "count": int(counts.get(s, 0)),
                 "pct": _num(100 * counts.get(s, 0) / total, 1) if total else 0.0}
                for s in SEGMENT_ORDER if counts.get(s, 0) > 0
            ],
        })
    return rows
