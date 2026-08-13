"""
main.py — FastAPI entry point for the Data Upsell Dashboard backend.

Start with:  uvicorn main:app --reload --port 8000
"""

from __future__ import annotations
import sys
from pathlib import Path
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# Make sure imports from this directory work when running via uvicorn
sys.path.insert(0, str(Path(__file__).parent))

from data_loader import load_all
from model_utils import load_or_train

from routes import overview as ov_mod
from routes import customers as cust_mod
from routes import model_routes as model_mod
from routes import targets as tgt_mod


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Load data and model on startup; nothing to clean up on shutdown."""
    print("Loading data from CSV files...")
    app_data = load_all()
    print(f"  OK Customers (full panel): {len(app_data.customers)} rows")
    print(f"  OK Smartphone users (cohort): {len(app_data.smartphone_users)} rows")
    print(f"  OK Targets: {len(app_data.targets)} rows")

    print("Loading / training model...")
    model_store = load_or_train()
    print(f"  OK Model ready ({model_store.metrics.get('model_name','model')}, LOO AUC={model_store.metrics['auc']:.3f})")

    ov_mod.set_app_data(app_data)
    cust_mod.set_app_data(app_data)
    model_mod.set_model_store(model_store)
    model_mod.set_app_data(app_data)
    tgt_mod.set_app_data(app_data)

    print("Backend ready -- http://localhost:8000")
    yield


app = FastAPI(
    title="Data Upsell Dashboard API",
    description="API for the MTN Rwanda Data Upsell analytics dashboard.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(ov_mod.router)
app.include_router(cust_mod.router)
app.include_router(model_mod.router)
app.include_router(tgt_mod.router)


@app.get("/")
def root():
    return {"status": "ok", "message": "Data Upsell Dashboard API — see /docs"}


@app.get("/health")
def health():
    return {"status": "ok"}
