"""
BHARAT-SHIELD v5.0 — 12-Feature Raid Doctrine PyTorch Trainer & ONNX Exporter
Trains a compact 3-layer MLP (12 -> 32 -> 16 -> 4) in PyTorch on balanced
multi-sensor telemetry windows and writes:
  - raid_intent.onnx (gitignored opset-17 protobuf, built locally / inside Docker)
  - doctrine_weights.json (committed pure-JSON trained weights for Cloud Build & Edge fallback)
  - ../../dashboard/src/engine/doctrineWeights.json (Next.js exact parity copy)
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np

CLASSES = ["SEAD_HUNTER", "DARK_SWARM", "DECOY_FEINT", "CIVIL_IFF"]
FEATURE_DIM = 12


def _varint(val: int) -> bytes:
    out = bytearray()
    v = val & 0xFFFFFFFFFFFFFFFF
    while v >= 0x80:
        out.append((v & 0x7F) | 0x80)
        v >>= 7
    out.append(v)
    return bytes(out)


def _field_varint(field: int, val: int) -> bytes:
    return _varint((field << 3) | 0) + _varint(val)


def _field_bytes(field: int, payload: bytes) -> bytes:
    return _varint((field << 3) | 2) + _varint(len(payload)) + payload


def _field_str(field: int, text: str) -> bytes:
    return _field_bytes(field, text.encode("utf-8"))


def _tensor_proto(name: str, arr: np.ndarray) -> bytes:
    f32 = np.ascontiguousarray(arr, dtype=np.float32)
    return b"".join(
        [b"".join(_field_varint(1, int(d)) for d in f32.shape)]
        + [_field_varint(2, 1), _field_str(8, name), _field_bytes(9, f32.tobytes())]
    )


def _value_info_proto(name: str, shape: List[int]) -> bytes:
    dims = b"".join(_field_bytes(1, _field_varint(1, d)) for d in shape)
    tensor_t = _field_varint(1, 1) + _field_bytes(2, dims)
    return _field_str(1, name) + _field_bytes(2, _field_bytes(1, tensor_t))


def _attr_int(name: str, val: int) -> bytes:
    return _field_str(1, name) + _field_varint(3, val) + _field_varint(20, 2)


def _node_proto(op_type: str, inputs: List[str], outputs: List[str], name: str, attrs: bytes = b"") -> bytes:
    return b"".join(
        [b"".join(_field_str(1, i) for i in inputs)]
        + [b"".join(_field_str(2, o) for o in outputs)]
        + [_field_str(3, name), _field_str(4, op_type), attrs]
    )


def export_onnx_from_layers(layers: List[Dict[str, object]], out_path: Path) -> None:
    initializers: List[bytes] = []
    nodes: List[bytes] = []
    curr_in = "features"

    for idx, layer in enumerate(layers):
        w = np.array(layer["weight"], dtype=np.float32)
        b = np.array(layer["bias"], dtype=np.float32)
        w_name = f"w{idx}"
        b_name = f"b{idx}"
        initializers.append(_tensor_proto(w_name, w))
        initializers.append(_tensor_proto(b_name, b))

        out_lin = "logits" if idx == len(layers) - 1 else f"h{idx}"
        nodes.append(
            _node_proto(
                "Gemm",
                [curr_in, w_name, b_name],
                [out_lin],
                f"gemm_{idx}",
                attrs=_field_bytes(5, _attr_int("transB", 1)),
            )
        )
        if idx < len(layers) - 1:
            out_relu = f"r{idx}"
            nodes.append(_node_proto("Relu", [out_lin], [out_relu], f"relu_{idx}"))
            curr_in = out_relu

    graph_proto = b"".join(
        [_field_bytes(1, n) for n in nodes]
        + [_field_str(2, "bharat_shield_raid_intent")]
        + [_field_bytes(5, t) for t in initializers]
        + [_field_bytes(11, _value_info_proto("features", [1, FEATURE_DIM]))]
        + [_field_bytes(12, _value_info_proto("logits", [1, len(CLASSES)]))]
    )
    model_proto = b"".join(
        [
            _field_varint(1, 8),
            _field_str(2, "bharat-shield-pytorch-onnx"),
            _field_str(3, "5.0.0"),
            _field_varint(4, 1),
            _field_bytes(7, graph_proto),
            _field_bytes(8, _field_str(1, "") + _field_varint(2, 17)),
        ]
    )
    out_path.write_bytes(model_proto)


def generate_12f_dataset(n_per_class: int = 1000, seed: int = 20261209) -> Tuple[np.ndarray, np.ndarray]:
    """
    12 features:
    [0] rangeM/10000, [1] speedMps/300, [2] altitudeM/5000, [3] closingSpeedMps/300,
    [4] rcsM2/10, [5] log1p(rfWatts)/5, [6] snrDb/40, [7] maneuverProbability,
    [8] acousticNorm (hz/200), [9] terrainMaskFlag, [10] iffTransponder, [11] radialAccelNorm
    """
    rng = np.random.default_rng(seed)
    xs: List[np.ndarray] = []
    ys: List[int] = []

    for _ in range(n_per_class):
        # 0: SEAD_HUNTER
        xs.append(np.array([
            rng.uniform(0.15, 0.78), rng.uniform(0.16, 0.40), rng.uniform(0.03, 0.16),
            rng.uniform(0.14, 0.38), rng.uniform(0.008, 0.045), rng.uniform(0.22, 0.68),
            rng.uniform(0.35, 0.85), rng.uniform(0.05, 0.55), rng.uniform(0.0, 0.6),
            rng.uniform(0.0, 0.4), 0.0, rng.uniform(0.05, 0.35),
        ], dtype=np.float32))
        ys.append(0)

        # 1: DARK_SWARM (RF-silent, rotor acoustic harmonics 120-180Hz -> 0.6..0.9, high maneuver)
        xs.append(np.array([
            rng.uniform(0.03, 0.35), rng.uniform(0.08, 0.25), rng.uniform(0.01, 0.07),
            rng.uniform(0.06, 0.24), rng.uniform(0.002, 0.018), 0.0,
            rng.uniform(0.25, 0.72), rng.uniform(0.45, 1.00), rng.uniform(0.60, 0.95),
            rng.uniform(0.1, 1.0), 0.0, rng.uniform(0.35, 0.95),
        ], dtype=np.float32))
        ys.append(1)

        # 2: DECOY_FEINT (chaff high RCS or biological low-speed no warhead, weak closing)
        is_chaff = rng.random() > 0.4
        xs.append(np.array([
            rng.uniform(0.10, 0.65), rng.uniform(0.02, 0.12), rng.uniform(0.02, 0.16),
            rng.uniform(0.0, 0.08),
            rng.uniform(0.18, 0.65) if is_chaff else rng.uniform(0.0005, 0.004),
            rng.uniform(0.0, 0.10), rng.uniform(0.12, 0.60), rng.uniform(0.15, 0.85),
            rng.uniform(0.0, 0.25), rng.uniform(0.0, 0.5), 0.0, rng.uniform(0.0, 0.30),
        ], dtype=np.float32))
        ys.append(2)

        # 3: CIVIL_IFF (commercial corridor ADS-B)
        xs.append(np.array([
            rng.uniform(0.20, 1.20), rng.uniform(0.45, 0.95), rng.uniform(0.30, 2.20),
            rng.uniform(0.10, 0.80), rng.uniform(0.40, 2.50), rng.uniform(0.45, 0.95),
            rng.uniform(0.55, 1.10), rng.uniform(0.0, 0.12), 0.0, 0.0, 1.0, rng.uniform(0.0, 0.08),
        ], dtype=np.float32))
        ys.append(3)

    x_arr = np.vstack(xs)
    y_arr = np.array(ys, dtype=np.int64)
    perm = rng.permutation(len(y_arr))
    return x_arr[perm], y_arr[perm]


def main() -> None:
    here = Path(__file__).resolve().parent
    onnx_path = here / "raid_intent.onnx"
    local_weights_path = here / "doctrine_weights.json"

    if "--from-json-weights" in sys.argv and local_weights_path.exists():
        data = json.loads(local_weights_path.read_text(encoding="utf-8"))
        export_onnx_from_layers(data["layers"], onnx_path)
        print(f"Materialized ONNX from JSON weights: {onnx_path} ({onnx_path.stat().st_size} bytes)")
        return

    import torch
    import torch.nn as nn

    torch.manual_seed(20261209)
    x_all, y_all = generate_12f_dataset(n_per_class=1000)
    split = int(0.8 * len(y_all))
    x_tr, y_tr = torch.from_numpy(x_all[:split]), torch.from_numpy(y_all[:split])
    x_val, y_val = torch.from_numpy(x_all[split:]), torch.from_numpy(y_all[split:])

    model = nn.Sequential(
        nn.Linear(FEATURE_DIM, 32),
        nn.ReLU(),
        nn.Linear(32, 16),
        nn.ReLU(),
        nn.Linear(16, len(CLASSES)),
    )
    opt = torch.optim.Adam(model.parameters(), lr=0.015, weight_decay=1e-4)
    loss_fn = nn.CrossEntropyLoss()

    for _ in range(180):
        opt.zero_grad()
        loss = loss_fn(model(x_tr), y_tr)
        loss.backward()
        opt.step()

    model.eval()
    with torch.no_grad():
        acc = float((model(x_val).argmax(dim=1) == y_val).float().mean().item())
    print(f"Trained 12-feature PyTorch RaidIntentMLP val accuracy: {acc * 100:.2f}%")
    if acc < 0.95:
        raise RuntimeError(f"Low accuracy: {acc}")

    layers_json: List[Dict[str, object]] = [
        {
            "weight": m.weight.detach().cpu().numpy().round(6).tolist(),
            "bias": m.bias.detach().cpu().numpy().round(6).tolist(),
        }
        for m in model
        if isinstance(m, nn.Linear)
    ]

    export_onnx_from_layers(layers_json, onnx_path)
    print(f"Generated {onnx_path} ({onnx_path.stat().st_size} bytes)")

    payload: Dict[str, object] = {
        "classes": CLASSES,
        "featureDim": FEATURE_DIM,
        "layers": layers_json,
        "validationAccuracy": round(acc, 4),
    }
    text = json.dumps(payload, indent=2) + "\n"
    local_weights_path.write_text(text, encoding="utf-8")
    ts_weights = here.parent.parent / "dashboard" / "src" / "engine" / "doctrineWeights.json"
    ts_weights.write_text(text, encoding="utf-8")
    print(f"Synced JSON parity weights to {local_weights_path} and {ts_weights}")


if __name__ == "__main__":
    main()
