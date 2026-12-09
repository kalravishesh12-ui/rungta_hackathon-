"""
BHARAT-SHIELD v5.0 — Google Cloud Run ONNX Raid Doctrine Microservice
FastAPI + ONNX Runtime CPU inference for 12-feature C-UAS telemetry windows.
"""

from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Dict, List

import numpy as np
import onnxruntime as ort
from fastapi import FastAPI
from pydantic import BaseModel, Field

CLASSES: List[str] = ["SEAD_HUNTER", "DARK_SWARM", "DECOY_FEINT", "CIVIL_IFF"]
MODEL_PATH = Path(__file__).resolve().parent / "raid_intent.onnx"

session = ort.InferenceSession(str(MODEL_PATH), providers=["CPUExecutionProvider"])
INPUT_NAME = session.get_inputs()[0].name

app = FastAPI(title="BHARAT-SHIELD Cloud Run ONNX Service", version="5.0.0")


class PredictIntentRequest(BaseModel):
    trackId: int = Field(ge=0)
    rangeM: float = Field(ge=0.0)
    speedMps: float = Field(ge=0.0)
    altitudeM: float = Field(ge=0.0)
    closingSpeedMps: float = Field(default=35.0, ge=0.0)
    rcsM2: float = Field(ge=0.0)
    rfWatts: float = Field(ge=0.0)
    snrDb: float
    maneuverProbability: float = Field(ge=0.0, le=1.0)
    acousticHz: float = Field(default=0.0, ge=0.0)
    terrainMasked: bool = False
    iffTransponder: bool = False
    radialAccelMps2: float = Field(default=1.5, ge=0.0)


class PredictIntentResponse(BaseModel):
    trackId: int
    doctrine: str
    confidence: float
    probabilities: Dict[str, float]
    latencyMs: float
    runtime: str = "cloudrun-onnxruntime"


def encode_12_features(req: PredictIntentRequest) -> np.ndarray:
    return np.array(
        [
            [
                min(req.rangeM / 10000.0, 2.0),
                min(req.speedMps / 300.0, 2.0),
                min(req.altitudeM / 5000.0, 3.0),
                min(req.closingSpeedMps / 300.0, 2.0),
                min(req.rcsM2 / 10.0, 5.0),
                min(float(np.log1p(req.rfWatts)) / 5.0, 1.5),
                max(-0.5, min(req.snrDb / 40.0, 2.0)),
                float(req.maneuverProbability),
                min(req.acousticHz / 200.0, 1.5),
                1.0 if req.terrainMasked else 0.0,
                1.0 if req.iffTransponder else 0.0,
                min(req.radialAccelMps2 / 30.0, 1.5),
            ]
        ],
        dtype=np.float32,
    )


@app.get("/health")
@app.get("/healthz")
def health() -> Dict[str, object]:
    return {"ok": True, "service": "bharat-shield-ml", "classes": CLASSES}


@app.post("/predict-intent", response_model=PredictIntentResponse)
@app.post("/predict", response_model=PredictIntentResponse)
def predict_intent(req: PredictIntentRequest) -> PredictIntentResponse:
    t0 = time.perf_counter()
    x = encode_12_features(req)
    logits = session.run(None, {INPUT_NAME: x})[0][0]
    shifted = logits - np.max(logits)
    exp = np.exp(shifted)
    probs = exp / np.sum(exp)
    best_idx = int(np.argmax(probs))
    return PredictIntentResponse(
        trackId=req.trackId,
        doctrine=CLASSES[best_idx],
        confidence=float(round(float(probs[best_idx]), 4)),
        probabilities={cls: float(round(float(probs[i]), 4)) for i, cls in enumerate(CLASSES)},
        latencyMs=round((time.perf_counter() - t0) * 1000.0, 3),
    )


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", "8080"))
    uvicorn.run(app, host="0.0.0.0", port=port)
