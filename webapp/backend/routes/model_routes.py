from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from typing import Any, Literal, Optional

router = APIRouter(prefix="/api/model", tags=["model"])

_model_store = None
_app_data = None

def set_model_store(store):
    global _model_store
    _model_store = store

def set_app_data(data):
    global _app_data
    _app_data = data


@router.get("/feature-importance")
def feature_importance() -> Any:
    """RF feature importances (top features for display)."""
    if _model_store is None:
        raise HTTPException(status_code=503, detail="Model not loaded")
    return {"features": _model_store.feature_importance}


@router.get("/metrics")
def model_metrics() -> Any:
    """Held-out AUC, precision, recall, confusion matrix, and ROC curve data."""
    if _model_store is None:
        raise HTTPException(status_code=503, detail="Model not loaded")
    return _model_store.metrics


@router.get("/feature-ranges")
def feature_ranges() -> Any:
    """Min/max/mean per feature — used to populate Predict tab sliders."""
    if _app_data is None:
        raise HTTPException(status_code=503, detail="Data not loaded")
    return _app_data.feature_ranges


class PredictInput(BaseModel):
    data_before_upgrade: float = Field(ge=0, description="Mean MB/day in the 30 days before upgrade")
    data_before_std: float = Field(ge=0, default=0.0, description="Std dev of daily MB before upgrade")
    days_used_before: float = Field(ge=0, le=30, default=15.0, description="Days with non-zero data use (0-30)")
    recharge_count_before: float = Field(ge=0, default=2.0, description="Number of recharges before upgrade")
    recharge_amt_before: float = Field(ge=0, default=500.0, description="Total RWF recharged before upgrade")
    momo_txn_per_month: float = Field(ge=0, default=5.0, description="MoMo transactions per month")
    anchor_price_rwf: float = Field(ge=0, default=500.0, description="Price of anchor product (RWF)")
    age_band: Literal["18-25", "26-35", "36-50", "51+"] = "26-35"
    region: Literal["Kigali", "Northern", "Southern", "Eastern", "Western"] = "Kigali"
    anchor_family: Literal["Data", "Voice", "VAS/Content", "RMS/Other", "Other"] = "VAS/Content"


@router.post("/predict")
def predict(body: PredictInput) -> Any:
    """
    Score a hypothetical customer using pre-upgrade features only.
    Returns growth probability, predicted class, plain-language interpretation,
    and recommended campaign action.
    """
    if _model_store is None:
        raise HTTPException(status_code=503, detail="Model not loaded")

    from model_utils import predict_one
    features = body.model_dump()
    result = predict_one(_model_store, features)
    return result
