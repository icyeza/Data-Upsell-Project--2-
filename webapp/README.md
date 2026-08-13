# Data Upsell Dashboard — Web App

Local analytics dashboard for the **Driving Data Upsell Among New Smartphone Users** project.

## Architecture

```
webapp/
├── backend/      FastAPI (Python) — serves data & model API on :8000
└── frontend/     React + Vite — dashboard UI on :5173
```

## Quick Start (two terminals)

### Terminal 1 — Backend

```bash
cd webapp/backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

On first launch the backend will automatically train the model and save it to
`webapp/backend/models/model.pkl`. Subsequent launches load from disk (fast).

### Terminal 2 — Frontend

```bash
cd webapp/frontend
npm install
npm run dev
```

Open **http://localhost:5173** in your browser.

## API docs

FastAPI auto-generates docs at **http://localhost:8000/docs** (Swagger UI).

## Ports

| Service   | Port |
|-----------|------|
| Backend   | 8000 |
| Frontend  | 5173 |

## Prerequisites

- Python 3.10+
- Node.js 18+
- The project pipeline must have been run first so the CSV files exist:
  - `data/customers.csv`, `data/usage_daily.csv`, `data/recharges.csv`
  - `outputs/smartphone_users.csv`, `outputs/model_predictions.csv`, `outputs/data_upsell_targets.csv`

  To generate them: from the project root, run `scripts/01_generate_dataset.py` through
  `scripts/04_campaign_targets.py` (or open `EDA_and_Pipeline.ipynb` and Run All).

## Data provenance

Charts and numbers that come from **synthetically generated** data carry a
"⚠ Synthetic data" badge. The real-sample analytics screens (device mix,
product family, data-attach rate, revenue) carry no badge.
See the project README for full data-provenance details.
