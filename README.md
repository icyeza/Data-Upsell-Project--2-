# Driving Data Upsell Among New Smartphone Users

End-to-end project for the Inter brief: identify recent feature-phone →
smartphone upgraders, analyse their data-usage behaviour, predict who
will grow data usage, and produce a ranked campaign list.

---

## ⚠️ Important — about the data

The supplied `Dataset_Sample.xlsx` is a **500-row purchase-transaction
log** (one purchase per phone number, with a device code and price). It
does **not** contain the device-upgrade history, upgrade dates, daily
data-usage time series, or recharge history that the project requires.

The pipeline therefore **keeps every real row** and **synthesises** the
missing layers around them, correlated with the real fields.

**What this means for results:**
- The **real-sample EDA** (notebook Section 5) = genuine findings.
- Everything else (synthetic cohort EDA, the model, the target list)
  demonstrates the **method**. The numbers reflect patterns the generator
  created, not real customer behaviour.
- To productionise: replace **only the data-preparation step** with real
  extracts that emit the same columns. Everything downstream runs
  unchanged.

---

## What to open first

### ➜ `EDA_and_Pipeline.ipynb` — the main deliverable

A **fully self-contained** notebook. Every step of the project — data
preparation, feature engineering, EDA, modelling, campaign targeting — is
implemented as runnable cells. No external scripts required: open it,
**Run All**, and walk through the whole project top to bottom. Running it
regenerates every CSV and figure from `Dataset_Sample.xlsx` alone.

The `/scripts` folder contains the **same logic split into standalone
modules**, for anyone who prefers to run the pipeline from the command
line or import pieces of it. The notebook does not depend on them.

## Project structure

```
project/
├── EDA_and_Pipeline.ipynb        MAIN DELIVERABLE — self-contained, Run All
├── README.md
├── data/
│   ├── Dataset_Sample.xlsx       Original real sample (provided)
│   ├── real_purchases.csv        Cleaned real sample          [generated]
│   ├── customers.csv             Customer master + upgrade     [synthetic]
│   ├── usage_daily.csv           Daily MB usage panel          [synthetic]
│   └── recharges.csv             Recharge events               [synthetic]
├── outputs/
│   ├── smartphone_users.csv      Phase 1 deliverable
│   ├── model_predictions.csv     Phase 3 deliverable
│   ├── data_upsell_targets.csv   Phase 4 deliverable
│   ├── roc_curve.png
│   ├── confusion_matrix.png
│   └── feature_importance.png
└── scripts/                      Optional — same logic as CLI modules
    ├── 01_generate_dataset.py        Phase 1 — clean + augment
    ├── 02_feature_engineering.py     Phase 1 — smartphone_users.csv
    ├── 03_modeling.py                Phase 3 — model + predictions
    ├── 04_campaign_targets.py        Phase 4 — campaign targets
    └── build_notebook.py             Regenerates the notebook
```

## How to run

**Notebook (recommended):**
```bash
pip install pandas numpy scikit-learn matplotlib openpyxl jupyter
jupyter notebook EDA_and_Pipeline.ipynb     # then: Run All
```

**Scripts (optional, equivalent):**
```bash
cd scripts
python 01_generate_dataset.py
python 02_feature_engineering.py
python 03_modeling.py
python 04_campaign_targets.py
```

## Mapping to the project brief

| Brief phase | Deliverable                     | Notebook section |
|-------------|---------------------------------|------------------|
| Phase 1     | `smartphone_users.csv`          | 2-4              |
| Phase 2     | EDA, segments, visuals          | 5-6              |
| Phase 3     | Model + prediction scores       | 7                |
| Phase 4     | `data_upsell_targets.csv`       | 8                |
| Phase 5     | The notebook = handover doc     | all              |

## Modelling notes

- **Target:** `data_after_upgrade > 1.5 × data_before_upgrade` (>=50% growth).
- **Leakage control:** the model uses **only pre-upgrade / static**
  features. All post-upgrade columns and the latent `digital_readiness`
  score are excluded — see notebook Section 7.
- **Models:** Logistic Regression + Random Forest are compared. To use
  XGBoost: `pip install xgboost` and swap the estimator (instructions in
  notebook Section 7.2).
