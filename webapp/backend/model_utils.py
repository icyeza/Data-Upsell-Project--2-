"""
model_utils.py
==============
Train (or load from disk) the model used in the project.

Mirrors scripts/03_modeling.py exactly.  Uses Leave-One-Out CV on the
full cohort (n=17) for evaluation, then retrains on all data for scoring.
Joblib persistence avoids retraining on every API start.
"""

from __future__ import annotations
import json
import os
from pathlib import Path
from typing import Optional
import numpy as np
import pandas as pd
import joblib

from sklearn.model_selection import LeaveOneOut, cross_val_predict
from sklearn.pipeline import Pipeline
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler, OneHotEncoder
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score, roc_curve, confusion_matrix

HERE         = Path(__file__).parent.resolve()
MODELS_DIR   = HERE / "models"
MODEL_PATH   = MODELS_DIR / "model.pkl"
METRICS_PATH = MODELS_DIR / "metrics.json"

PROJECT_ROOT = HERE.parent.parent
OUTPUTS      = PROJECT_ROOT / "outputs"

SEED             = 42
GROWTH_THRESHOLD = 1.5

NUMERIC_FEATURES = [
    "data_before_upgrade", "data_before_std", "days_used_before",
    "voice_traffic_before", "voice_share_before", "data_revenue_before",
    "recharge_count_before", "recharge_amt_before",
    "tenure_days",
]
CATEGORICAL_FEATURES = []          # no demographics in real dataset
ALL_FEATURES         = NUMERIC_FEATURES + CATEGORICAL_FEATURES

LEAKAGE_COLUMNS = [
    "data_after_upgrade", "data_after_std", "days_active_after",
    "time_to_first_data_use", "data_growth_ratio", "data_growth_abs",
    "recharge_count_after", "recharge_amt_after", "recharge_growth",
]


class ModelStore:
    pipeline:           Pipeline
    feature_importance: list[dict]
    metrics:            dict


def _make_pipeline(model) -> Pipeline:
    num_pre = Pipeline([
        ("impute", SimpleImputer(strategy="constant", fill_value=0)),
        ("scale",  StandardScaler()),
    ])
    transformers = [("num", num_pre, NUMERIC_FEATURES)]
    if CATEGORICAL_FEATURES:
        transformers.append(
            ("cat", OneHotEncoder(handle_unknown="ignore"), CATEGORICAL_FEATURES)
        )
    pre = ColumnTransformer(transformers)
    return Pipeline([("prep", pre), ("model", model)])


def train_and_save(smartphone_users_path: Optional[Path] = None) -> ModelStore:
    """LOO evaluation, then full-data retrain. Saves model + metrics to disk."""
    MODELS_DIR.mkdir(exist_ok=True)

    path = smartphone_users_path or (OUTPUTS / "smartphone_users.csv")
    df   = pd.read_csv(path)
    df["target"] = (
        df["data_after_upgrade"] > GROWTH_THRESHOLD * df["data_before_upgrade"]
    ).astype(int)

    # fill any missing features
    for col in NUMERIC_FEATURES:
        if col not in df.columns:
            df[col] = 0.0

    X = df[ALL_FEATURES]
    y = df["target"]
    loo = LeaveOneOut()

    rf = _make_pipeline(
        RandomForestClassifier(n_estimators=300, max_depth=4,
                               class_weight="balanced", random_state=SEED))
    lr = _make_pipeline(
        LogisticRegression(max_iter=1000, class_weight="balanced"))

    rf_loo = cross_val_predict(rf, X, y, cv=loo, method="predict_proba")[:, 1]
    lr_loo = cross_val_predict(lr, X, y, cv=loo, method="predict_proba")[:, 1]
    rf_auc = roc_auc_score(y, rf_loo)
    lr_auc = roc_auc_score(y, lr_loo)

    # Retrain on full data for scoring
    rf.fit(X, y)
    lr.fit(X, y)

    best_pipe     = rf if rf_auc >= lr_auc else lr
    best_loo_prob = rf_loo if rf_auc >= lr_auc else lr_loo
    best_auc      = max(rf_auc, lr_auc)
    best_pred     = (best_loo_prob >= 0.5).astype(int)

    cm = confusion_matrix(y, best_pred)
    tn, fp, fn, tp = cm.ravel()

    rf_fpr, rf_tpr, _ = roc_curve(y, rf_loo)
    lr_fpr, lr_tpr, _ = roc_curve(y, lr_loo)

    # Feature importances from RF
    imp_vals = rf.named_steps["model"].feature_importances_
    importance = sorted(
        [{"name": n, "importance": round(float(v), 5)}
         for n, v in zip(NUMERIC_FEATURES, imp_vals)],
        key=lambda x: x["importance"], reverse=True,
    )

    metrics = {
        "model_name":       "Random Forest" if rf_auc >= lr_auc else "Logistic Regression",
        "evaluation":       "Leave-One-Out CV",
        "auc":              round(best_auc, 4),
        "rf_auc":           round(rf_auc, 4),
        "lr_auc":           round(lr_auc, 4),
        "confusion_matrix": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
        "base_rate":        round(float(y.mean()), 4),
        "cohort_size":      len(df),
        "note":             "LOO CV; n=17 real upgraders — interpret with caution",
        "roc_curves": {
            "rf": {"fpr": [round(x, 4) for x in rf_fpr.tolist()],
                   "tpr": [round(x, 4) for x in rf_tpr.tolist()],
                   "auc": round(rf_auc, 4)},
            "lr": {"fpr": [round(x, 4) for x in lr_fpr.tolist()],
                   "tpr": [round(x, 4) for x in lr_tpr.tolist()],
                   "auc": round(lr_auc, 4)},
        },
    }

    joblib.dump(best_pipe, MODEL_PATH)
    with open(METRICS_PATH, "w") as f:
        json.dump({"metrics": metrics, "importance": importance}, f, indent=2)

    store = ModelStore()
    store.pipeline           = best_pipe
    store.feature_importance = importance
    store.metrics            = metrics
    return store


def load_or_train() -> ModelStore:
    if MODEL_PATH.exists() and METRICS_PATH.exists():
        try:
            pipe = joblib.load(MODEL_PATH)
            with open(METRICS_PATH) as f:
                saved = json.load(f)
            store = ModelStore()
            store.pipeline           = pipe
            store.feature_importance = saved["importance"]
            store.metrics            = saved["metrics"]
            return store
        except Exception:
            pass
    return train_and_save()


def predict_one(store: ModelStore, features: dict) -> dict:
    row = pd.DataFrame([features])
    for col in NUMERIC_FEATURES:
        if col not in row.columns:
            row[col] = 0.0

    prob      = float(store.pipeline.predict_proba(row[ALL_FEATURES])[:, 1][0])
    predicted = int(prob >= 0.5)
    interp    = _interpret(features, prob, store.feature_importance)
    action, offer = _recommend_from_score(
        prob, float(features.get("data_before_upgrade", 0)))

    return {
        "prob_growth":        round(prob, 4),
        "predicted":          predicted,
        "interpretation":     interp,
        "recommended_action": action,
        "offer":              offer,
    }


def _interpret(features: dict, prob: float, importance: list[dict]) -> str:
    direction = "likely" if prob >= 0.5 else "unlikely"
    strength  = ("strongly" if abs(prob - 0.5) > 0.3
                 else "moderately" if abs(prob - 0.5) > 0.15
                 else "slightly")
    top_feats = [f["name"] for f in importance[:3] if f["name"] in features]
    feat_labels = {
        "data_before_upgrade":  "pre-upgrade data usage",
        "voice_traffic_before": "voice activity",
        "voice_share_before":   "voice revenue share",
        "data_revenue_before":  "pre-upgrade data revenue",
        "recharge_count_before":"recharge frequency",
        "recharge_amt_before":  "recharge amounts",
        "days_used_before":     "days of prior data use",
        "data_before_std":      "usage variability",
        "tenure_days":          "time observed before upgrade",
    }
    readable   = [feat_labels.get(f, f) for f in top_feats[:2]]
    driver_str = " and ".join(readable) if readable else "the provided features"
    return (
        f"This customer is {strength} {direction} to grow their data usage "
        f"(probability: {prob:.0%}). "
        f"The prediction is mainly driven by {driver_str}."
    )


def _recommend_from_score(prob: float, data_before: float) -> tuple[str, str]:
    high = prob >= 0.50
    if data_before < 2:
        return ("Upsell — predicted to grow", "Low-cost data pack") if high \
               else ("Onboarding campaign", "Free data trial + internet tips")
    elif data_before < 30:
        return ("Upsell — predicted to grow", "Low-cost data pack") if high \
               else ("Educate before upsell", "Usage tips + small bonus data")
    else:
        return ("Premium upsell", "Larger data bundle / loyalty reward") if high \
               else ("Retain — light touch", "Loyalty check-in")
