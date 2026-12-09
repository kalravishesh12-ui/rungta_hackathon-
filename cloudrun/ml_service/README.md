# BHARAT-SHIELD v5.0 — Google Cloud Run ONNX Doctrine Service

Ultra-lightweight CPU FastAPI + ONNX Runtime microservice classifying fused C-UAS track kinematics and RF telemetry into operational raid doctrine (`SEAD_HUNTER`, `DARK_SWARM`, `DECOY_FEINT`, `CIVIL_IFF`). Zero pickle files (`.pt`/`.pth`); only standard ONNX IR v8 (`doctrine_classifier.onnx`).

## Re-train & Export ONNX Model

```bash
python3 train_and_export.py
```

## Deploy to Google Cloud Run (`asia-south1`)

```bash
gcloud run deploy bharat-shield-ml \
  --source ./cloudrun/ml_service \
  --region asia-south1 \
  --allow-unauthenticated \
  --cpu 2 --memory 2Gi --cpu-boost \
  --min-instances 1 --max-instances 3
```

Then set `CLOUD_RUN_ML_URL=https://<service-url>` in `dashboard/.env.local` (server-side only, never `NEXT_PUBLIC_`). After demo/grading completes, reset `--min-instances 0` to eliminate idle billing.
