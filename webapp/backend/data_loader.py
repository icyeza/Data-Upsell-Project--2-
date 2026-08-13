"""
data_loader.py
==============
Loads all project CSVs into memory on startup and pre-computes
aggregated statistics needed by the API routes.

Data provenance (real data edition):
  - customers.csv       REAL — 390 customers from daily telco panel
  - usage_daily.csv     REAL — daily data/voice/revenue for 17 cohort members
  - recharges.csv       REAL — recharge events for cohort members
  - smartphone_users.csv / model_predictions.csv / data_upsell_targets.csv
                        — derived from real data
"""

from __future__ import annotations
import os
from pathlib import Path
from typing import Optional
import numpy as np
import pandas as pd

HERE         = Path(__file__).parent.resolve()
PROJECT_ROOT = HERE.parent.parent
DATA         = PROJECT_ROOT / "data"
OUTPUTS      = PROJECT_ROOT / "outputs"


class AppData:
    # raw tables
    customers:        pd.DataFrame
    usage_daily:      pd.DataFrame
    recharges:        pd.DataFrame
    # derived tables
    smartphone_users: pd.DataFrame
    model_predictions: pd.DataFrame
    targets:          pd.DataFrame
    # pre-computed aggregations
    cohort_overview:  dict
    feature_ranges:   dict
    # panel bounds (used to clamp the date-range picker)
    panel_start:      pd.Timestamp
    panel_end:        pd.Timestamp


def _require(path: Path, name: str) -> pd.DataFrame:
    if not path.exists():
        raise FileNotFoundError(
            f"Required file not found: {path}\n"
            f"Run the pipeline scripts (01–04) first."
        )
    # Peek at headers to check if user_id column exists, then force it to str
    # so that values like "+12140695401" aren't silently parsed as integers.
    import csv as _csv
    with open(path, newline="", encoding="utf-8") as f:
        headers = next(_csv.reader(f))
    dtype = {"user_id": str} if "user_id" in headers else {}
    return pd.read_csv(path, dtype=dtype)


def load_all() -> AppData:
    app = AppData()
    app.customers         = _require(DATA    / "customers.csv",            "customers")
    app.usage_daily       = _require(DATA    / "usage_daily.csv",          "usage_daily")
    app.recharges         = _require(DATA    / "recharges.csv",            "recharges")
    app.smartphone_users  = _require(OUTPUTS / "smartphone_users.csv",     "smartphone_users")
    app.model_predictions = _require(OUTPUTS / "model_predictions.csv",    "model_predictions")
    app.targets           = _require(OUTPUTS / "data_upsell_targets.csv",  "data_upsell_targets")

    # Parse dates once at load time so every request can slice cheaply.
    app.usage_daily["date"] = pd.to_datetime(app.usage_daily["date"], errors="coerce")
    app.recharges["date"]   = pd.to_datetime(app.recharges["date"],   errors="coerce")
    app.panel_start = app.usage_daily["date"].min()
    app.panel_end   = app.usage_daily["date"].max()

    app.cohort_overview = _compute_cohort_overview(
        app.smartphone_users, app.model_predictions,
        app.usage_daily, app.customers, app.recharges
    )
    app.feature_ranges = _compute_feature_ranges(app.smartphone_users)
    return app


def _compute_cohort_overview(
    su: pd.DataFrame,
    preds: pd.DataFrame,
    usage: pd.DataFrame,
    customers: pd.DataFrame,
    recharges: Optional[pd.DataFrame] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
) -> dict:
    """
    Build the full Insights payload for the window [date_from, date_to].

    The window is applied in two places, which is what makes the date picker
    actually bite:
      * event tables (usage_daily, recharges) are clipped to the window;
      * the upgrade cohort is restricted to customers who upgraded inside it.
    With no window given, everything falls back to the full panel.
    """
    import analytics as an

    usage = usage.copy()
    if not np.issubdtype(usage["date"].dtype, np.datetime64):
        usage["date"] = pd.to_datetime(usage["date"], errors="coerce")

    if recharges is None:
        recharges = pd.DataFrame(columns=["user_id", "date", "amount_rwf", "window"])
    else:
        recharges = recharges.copy()
        if len(recharges) and not np.issubdtype(recharges["date"].dtype, np.datetime64):
            recharges["date"] = pd.to_datetime(recharges["date"], errors="coerce")

    panel_start = usage["date"].min()
    panel_end   = usage["date"].max()
    win_start = pd.Timestamp(date_from) if date_from else panel_start
    win_end   = pd.Timestamp(date_to)   if date_to   else panel_end
    filtered  = bool(date_from or date_to)

    usage = usage[(usage["date"] >= win_start) & (usage["date"] <= win_end)]
    if len(recharges):
        recharges = recharges[(recharges["date"] >= win_start) & (recharges["date"] <= win_end)]

    months = an.month_span(win_start, win_end)

    # Restrict cohort-level stats to real upgraders only
    upgrader_col = "recent_upgrader"
    upgraders = su[su[upgrader_col] == True].copy() if upgrader_col in su.columns else su.copy()

    # ...and, when a window is set, to those who upgraded inside it.
    if filtered and "upgrade_date" in upgraders.columns:
        up_dates = pd.to_datetime(upgraders["upgrade_date"], errors="coerce")
        upgraders = upgraders[(up_dates >= win_start) & (up_dates <= win_end)]

    merged = upgraders.merge(
        preds[["user_id", "prob_growth", "predicted", "actual"]],
        on="user_id", how="left"
    )
    def _safe_mean(df, col, dec=2):
        """Mean that returns None (not NaN) for empty/all-null columns — NaN is not valid JSON."""
        if col not in df.columns:
            return None
        v = df[col].dropna().mean()
        return None if pd.isna(v) else round(float(v), dec)

    cohort_size = len(upgraders)
    pct_grew    = round(100 * merged["actual"].dropna().mean(), 1) if "actual" in merged and merged["actual"].notna().any() else None
    mean_prob   = _safe_mean(merged, "prob_growth", 3)

    def _seg(mb):
        if pd.isna(mb): return "Unknown"
        if mb < 2:   return "Non-data user"
        if mb < 30:  return "Low adopter"
        return "High adopter"

    if "data_after_upgrade" in merged.columns:
        merged["segment"] = merged["data_after_upgrade"].apply(_seg)
    else:
        merged["segment"] = "Unknown"

    # Bring in upgrade_date for segment date info
    if "upgrade_date" in upgraders.columns:
        merged["upgrade_date"] = upgraders["upgrade_date"].values
    elif "upgrade_date" in customers.columns:
        date_map = customers.set_index("user_id")["upgrade_date"]
        merged["upgrade_date"] = merged["user_id"].map(date_map)

    seg_df = merged[merged["segment"] != "Unknown"]
    seg_counts = seg_df["segment"].value_counts()
    segment_counts = []
    for k, v in seg_counts.items():
        seg_subset = seg_df[seg_df["segment"] == k]
        dates = pd.to_datetime(seg_subset["upgrade_date"].dropna())
        entry = {
            "segment": k,
            "count": int(v),
            "pct": round(100 * v / max(len(seg_df), 1), 1),
        }
        if len(dates) > 0:
            entry["earliest_upgrade"] = str(dates.min().date())
            entry["latest_upgrade"] = str(dates.max().date())
        segment_counts.append(entry)

    usage_before_mean = _safe_mean(upgraders, "data_before_upgrade")
    usage_after_mean  = _safe_mean(upgraders, "data_after_upgrade")

    # Before/after scatter — upgraders only (non-upgraders have no data_after_upgrade)
    scatter_data = []
    if "data_before_upgrade" in upgraders.columns and "data_after_upgrade" in upgraders.columns:
        scatter_df = upgraders[["data_before_upgrade", "data_after_upgrade", "user_id"]].dropna(
            subset=["data_after_upgrade"]).copy()
        scatter_df = scatter_df.rename(columns={
            "data_before_upgrade": "before",
            "data_after_upgrade":  "after",
        })
        scatter_df["before"] = scatter_df["before"].round(2)
        scatter_df["after"]  = scatter_df["after"].round(2)
        scatter_data = scatter_df.to_dict(orient="records")

    # Histograms — upgraders only. Both series share one set of bin edges,
    # otherwise the two bars can't be plotted against a common x-axis.
    before_hist, after_hist = [], []
    if {"data_before_upgrade", "data_after_upgrade"} <= set(upgraders.columns):
        before_hist, after_hist = _paired_histogram(
            upgraders["data_before_upgrade"],
            upgraders["data_after_upgrade"],
            bins=8,
        )

    # Usage trajectory
    cohort_ids = set(upgraders["user_id"])
    trajectory, trajectory_upgrade_date = _compute_trajectory(usage, customers, cohort_ids)

    # Adopter trait comparison — upgraders only
    low  = merged[merged["segment"] == "Low adopter"]
    high = merged[merged["segment"] == "High adopter"]

    def _mean(df, col):
        return round(float(df[col].mean()), 2) if col in df.columns and len(df) > 0 else 0

    adopter_traits = {
        "low":  {
            "voice_traffic_before":  _mean(low,  "voice_traffic_before"),
            "recharge_count_before": _mean(low,  "recharge_count_before"),
            "data_before_upgrade":   _mean(low,  "data_before_upgrade"),
            "voice_share_before":    _mean(low,  "voice_share_before"),
        },
        "high": {
            "voice_traffic_before":  _mean(high, "voice_traffic_before"),
            "recharge_count_before": _mean(high, "recharge_count_before"),
            "data_before_upgrade":   _mean(high, "data_before_upgrade"),
            "voice_share_before":    _mean(high, "voice_share_before"),
        },
    }

    # ── Monthly device views ────────────────────────────────────────────
    device_mix   = an.device_mix_monthly(customers, months, win_start, win_end)
    device_moves = an.device_movement_monthly(customers, months, win_start, win_end)

    # Headline device distribution = the reconstructed mix at the END of the
    # window, so it moves with the date picker instead of being frozen.
    if device_mix["rows"]:
        last = device_mix["rows"][-1]
        device_distribution = [
            {"device": d, "count": last.get(d, 0)}
            for d in device_mix["device_types"] if last.get(d, 0) > 0
        ]
        device_distribution.sort(key=lambda r: r["count"], reverse=True)
    else:
        dev_dist = customers["real_device_label"].value_counts().reset_index()
        dev_dist.columns = ["device", "count"]
        device_distribution = dev_dist.to_dict(orient="records")

    # ── Window / money / traffic blocks ─────────────────────────────────
    window_adoption = an.adoption_window(upgraders)
    window_compare  = an.window_comparison(usage, recharges, cohort_ids)
    monthly         = an.monthly_money(usage, recharges, months)
    by_device       = an.device_money(usage, recharges, customers)
    seg_by_month    = an.segments_by_month(merged, months)

    recharge_totals = None
    if len(recharges):
        recharge_totals = {
            "count":       int(len(recharges)),
            "amount":      round(float(recharges["amount_rwf"].sum()), 0),
            "users":       int(recharges["user_id"].nunique()),
            "avg_amount":  round(float(recharges["amount_rwf"].mean()), 0),
        }

    active_data_users = int(usage.loc[usage["data_mb"] > 0, "user_id"].nunique()) if len(usage) else 0
    active_users      = int(usage["user_id"].nunique()) if len(usage) else 0
    total_data_mb     = round(float(usage["data_mb"].sum()), 0) if len(usage) else 0.0

    # Revenue mix — computed from usage_daily (all customers, all rows)
    rev_totals = None
    avg_data_mb_all = None
    rev_cols_usage = ["data_revenue", "voice_revenue", "sms_revenue"]
    if all(c in usage.columns for c in rev_cols_usage):
        total_data  = float(usage["data_revenue"].sum())
        total_voice = float(usage["voice_revenue"].sum())
        total_sms   = float(usage["sms_revenue"].sum())
        total_rev   = total_data + total_voice + total_sms
        if total_rev > 0:
            rev_totals = {
                "data":  round(total_data,  0),
                "voice": round(total_voice, 0),
                "sms":   round(total_sms,   0),
                "data_share_pct":  round(100 * total_data  / total_rev, 1),
                "voice_share_pct": round(100 * total_voice / total_rev, 1),
                "sms_share_pct":   round(100 * total_sms   / total_rev, 1),
            }
    if "data_mb" in usage.columns and len(usage):
        avg_data_mb_all = round(float(usage["data_mb"].mean()), 2)

    return {
        "cohort_size":          cohort_size,
        "pct_grew_data":        pct_grew,
        "mean_prob_growth":     mean_prob,
        "usage_before_mean":    usage_before_mean,
        "usage_after_mean":     usage_after_mean,
        "segment_counts":       segment_counts,
        "scatter_data":         scatter_data,
        "before_dist":          before_hist,
        "after_dist":           after_hist,
        "trajectory":           trajectory,
        "trajectory_upgrade_date": trajectory_upgrade_date,
        "adopter_traits":       adopter_traits,
        "device_distribution":  device_distribution,
        "all_customers_count":  len(customers),
        "human_customers_count": int((customers["real_device_label"] != "M2M").sum()),
        "revenue_totals":       rev_totals,
        "avg_data_mb_all":      avg_data_mb_all,

        # ── monthly / windowed blocks ──
        "device_mix_monthly":      device_mix["rows"],
        "device_types":            device_mix["device_types"],
        "device_movement_monthly": device_moves["rows"],
        "device_net_movement":     device_moves["net_rows"],
        "transition_types":        device_moves["transition_types"],
        "total_device_moves":      device_moves["total_moves"],
        "peak_move_month":         device_moves["peak_month"],
        "window_adoption":         window_adoption,
        "window_comparison":       window_compare,
        "monthly_metrics":         monthly,
        "device_money":            by_device,
        "segments_by_month":       seg_by_month,
        "recharge_totals":         recharge_totals,
        "active_users":            active_users,
        "active_data_users":       active_data_users,
        "active_data_user_pct":    round(100 * active_data_users / active_users, 1) if active_users else 0.0,
        "total_data_mb":           total_data_mb,

        # ── window metadata ──
        "date_range": {
            "from":       win_start.strftime("%Y-%m-%d") if pd.notna(win_start) else None,
            "to":         win_end.strftime("%Y-%m-%d")   if pd.notna(win_end)   else None,
            "filtered":   filtered,
            "days":       int((win_end - win_start).days) + 1 if pd.notna(win_start) and pd.notna(win_end) else 0,
            "panel_from": panel_start.strftime("%Y-%m-%d") if pd.notna(panel_start) else None,
            "panel_to":   panel_end.strftime("%Y-%m-%d")   if pd.notna(panel_end)   else None,
        },
        "months": [{"month": str(p), "label": an.month_label(p)} for p in months],

        "data_source":          "real",
        "note":                 f"{cohort_size} real FeaturePhone/Basic->Smartphone upgraders. LOO CV AUC ~0.62.",
    }


def _histogram(series: pd.Series, bins: int, label: str) -> list[dict]:
    counts, edges = np.histogram(series.dropna(), bins=bins)
    return [
        {"bin": f"{edges[i]:.0f}-{edges[i+1]:.0f}", "count": int(c), "series": label}
        for i, c in enumerate(counts)
    ]


_ZERO_MB = 0.01  # below this a customer is "not using data at all"


def _paired_histogram(a: pd.Series, b: pd.Series, bins: int = 6) -> tuple[list[dict], list[dict]]:
    """
    Histogram two series onto ONE set of bands so they can be drawn as paired
    bars against a shared x-axis.

    Data usage is dominated by exact zeros and then heavily right-skewed, so:
      * zeros get their own explicit band — they are the campaign's target group
        and shouldn't be blurred into a "0–148 MB" bucket;
      * the positive values are split on quantiles, so each band holds a similar
        slice of the cohort instead of one band holding 90% of it.
    """
    a = pd.to_numeric(a, errors="coerce").dropna()
    b = pd.to_numeric(b, errors="coerce").dropna()
    combined = pd.concat([a, b])
    if combined.empty:
        return [], []

    positive = combined[combined >= _ZERO_MB]
    if positive.empty:
        labels, edges = ["No data use"], None
    else:
        qs = np.linspace(0, 1, min(bins, max(2, positive.nunique())) + 1)
        edges = np.unique(np.quantile(positive, qs))
        edges = np.asarray(edges, dtype=float)
        edges[0] = _ZERO_MB
        edges[-1] = np.nextafter(edges[-1], np.inf)  # keep the max inside the last band

        def _fmt(v):
            if v >= 100: return f"{v:.0f}"
            if v >= 10:  return f"{v:.0f}"
            if v >= 1:   return f"{v:.1f}"
            return f"{v:.2f}"

        labels = ["No data use"] + [
            f"{_fmt(edges[i])}–{_fmt(edges[i + 1])}" for i in range(len(edges) - 1)
        ]

    def _rows(s, name):
        zeros = int((s < _ZERO_MB).sum())
        counts = [zeros]
        if edges is not None:
            counts += [int(c) for c in np.histogram(s[s >= _ZERO_MB], bins=edges)[0]]
        return [
            {"bin": labels[i], "count": counts[i], "series": name}
            for i in range(len(labels))
        ]

    return _rows(a, "before"), _rows(b, "after")


def _compute_trajectory(usage: pd.DataFrame, customers: pd.DataFrame,
                        cohort_ids: Optional[set] = None) -> tuple:
    """Returns (trajectory_records, median_upgrade_date_str)."""
    if cohort_ids is None:
        cohort_ids = set(customers.loc[customers["recent_upgrader"] == True, "user_id"])
    cust_idx   = customers[customers["user_id"].isin(cohort_ids)].set_index("user_id")

    usage_coh = usage[usage["user_id"].isin(cohort_ids)].copy()
    usage_coh["date"] = pd.to_datetime(usage_coh["date"])
    if usage_coh.empty or cust_idx.empty:
        return [], None

    upgrade_dates = pd.to_datetime(cust_idx["upgrade_date"].dropna())
    median_upgrade = upgrade_dates.median() if len(upgrade_dates) > 0 else None

    def _days(row):
        uid = row["user_id"]
        try:
            up = pd.Timestamp(cust_idx.loc[uid, "upgrade_date"])
            return (row["date"] - up).days
        except Exception:
            return np.nan

    usage_coh["days_since_upgrade"] = usage_coh.apply(_days, axis=1)
    usage_coh = usage_coh.dropna(subset=["days_since_upgrade"])
    usage_coh["days_since_upgrade"] = usage_coh["days_since_upgrade"].astype(int)

    traj = (
        usage_coh.groupby("days_since_upgrade")["data_mb"]
        .mean().reset_index().sort_values("days_since_upgrade")
    )
    traj.columns = ["day", "mean_mb"]
    traj["mean_mb"] = traj["mean_mb"].round(2)
    traj = traj[(traj["day"] >= -30) & (traj["day"] <= 60)]

    if median_upgrade is not None:
        traj["date"] = (median_upgrade + pd.to_timedelta(traj["day"], unit="D")).dt.strftime("%Y-%m-%d")
        median_str = median_upgrade.strftime("%Y-%m-%d")
    else:
        traj["date"] = ""
        median_str = None

    return traj.to_dict(orient="records"), median_str


def _compute_feature_ranges(su: pd.DataFrame) -> dict:
    from model_utils import NUMERIC_FEATURES, CATEGORICAL_FEATURES
    ranges = {}
    for col in NUMERIC_FEATURES:
        if col not in su.columns:
            continue
        s = su[col].dropna()
        ranges[col] = {
            "min":    round(float(s.min()),    2),
            "max":    round(float(s.max()),    2),
            "mean":   round(float(s.mean()),   2),
            "median": round(float(s.median()), 2),
            "p25":    round(float(s.quantile(0.25)), 2),
            "p75":    round(float(s.quantile(0.75)), 2),
        }
    # no categorical features in real dataset
    return ranges


def build_customer_detail(
    app: AppData,
    user_id: str,
    model_importance: Optional[list] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
) -> Optional[dict]:
    """Full profile for one cohort customer."""
    su  = app.smartphone_users
    row = su[su["user_id"] == user_id]

    if row.empty:
        # Customer exists in master data but not in upgrade cohort
        cust_row = app.customers[app.customers["user_id"] == user_id]
        if cust_row.empty:
            return None
        c = cust_row.iloc[0].to_dict()

        def _native(v):
            if v is None: return None
            if isinstance(v, float) and np.isnan(v): return None
            return v.item() if hasattr(v, "item") else v

        return {
            "user_id":          user_id,
            "phone_number":     int(_native(c.get("phone_number", 0))),
            "upgrade_date":     None,
            "segment":          None,
            "prob_growth":      None,
            "predicted":        None,
            "actual":           None,
            "suggested_action": None,
            "offer_type":       None,
            "in_cohort":        False,
            "features": {
                "real_device_label": _native(c.get("real_device_label")),
                "obs_days":          _native(c.get("obs_days")),
                "anchor_date":       str(c["anchor_date"]) if pd.notna(c.get("anchor_date")) else None,
            },
            "usage_series":    [],
            "recharge_events": [],
        }

    row = row.iloc[0].to_dict()

    pred_row = app.model_predictions[app.model_predictions["user_id"] == user_id]
    prob_growth = float(pred_row["prob_growth"].iloc[0]) if not pred_row.empty else None
    predicted   = int(pred_row["predicted"].iloc[0])    if not pred_row.empty else None
    _actual     = pred_row["actual"].iloc[0]              if not pred_row.empty else None
    actual      = int(_actual) if _actual is not None and pd.notna(_actual) else None

    tgt_row          = app.targets[app.targets["user_id"] == user_id]
    segment          = str(tgt_row["segment"].iloc[0])          if not tgt_row.empty else None
    suggested_action = str(tgt_row["suggested_action"].iloc[0]) if not tgt_row.empty else None
    offer_type       = str(tgt_row["offer_type"].iloc[0])       if not tgt_row.empty else None

    # Daily usage time series
    usage_ts = app.usage_daily[app.usage_daily["user_id"] == user_id].copy()
    usage_ts["date"] = pd.to_datetime(usage_ts["date"])
    if date_from:
        usage_ts = usage_ts[usage_ts["date"] >= pd.Timestamp(date_from)]
    if date_to:
        usage_ts = usage_ts[usage_ts["date"] <= pd.Timestamp(date_to)]
    usage_ts = usage_ts.sort_values("date")

    cust_row    = app.customers[app.customers["user_id"] == user_id]
    upgrade_date = None
    if not cust_row.empty and pd.notna(cust_row.iloc[0].get("upgrade_date")):
        upgrade_date = str(cust_row.iloc[0]["upgrade_date"])
        up_ts = pd.Timestamp(upgrade_date)
        usage_ts["days_since_upgrade"] = (usage_ts["date"] - up_ts).dt.days

    usage_series = usage_ts[["date", "data_mb", "voice_mins",
                              "data_revenue", "voice_revenue"]].copy()
    usage_series["date"] = usage_series["date"].dt.strftime("%Y-%m-%d")
    if "days_since_upgrade" in usage_ts.columns:
        usage_series["day"] = usage_ts["days_since_upgrade"].values

    # Recharge events
    rch = app.recharges[app.recharges["user_id"] == user_id].copy()
    rch["date"] = pd.to_datetime(rch["date"]).dt.strftime("%Y-%m-%d")
    rch = rch.sort_values("date")

    # Clean NaN for JSON
    features = {
        k: (None if (isinstance(v, float) and np.isnan(v)) else
            (v.item() if hasattr(v, "item") else v))
        for k, v in row.items()
    }

    return {
        "user_id":          user_id,
        "phone_number":     int(row.get("phone_number", 0)),
        "upgrade_date":     upgrade_date,
        "segment":          segment,
        "prob_growth":      round(prob_growth, 4) if prob_growth is not None else None,
        "predicted":        predicted,
        "actual":           actual,
        "suggested_action": suggested_action,
        "offer_type":       offer_type,
        "in_cohort":        True,
        "recent_upgrader":  bool(row.get("recent_upgrader", False)),
        "features":         features,
        "usage_series":     usage_series.to_dict(orient="records"),
        "recharge_events":  rch[["date", "amount_rwf", "window"]].to_dict(orient="records"),
    }
