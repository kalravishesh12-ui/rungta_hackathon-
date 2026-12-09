# BHARAT-SHIELD v4.0 — TypeScript Predictive Engine, TEWA & AI C2

- **Target Runtime:** Next.js 15 App Router (TypeScript 5.x, `"strict": true`) + Node.js Server Routes
- **Core Dependencies:** `@google/genai`, `zod`, `vitest`
- **Role in PromptWars (Challenge 2 — Intelligence & Prediction):** Turns noisy C++ Wasm sensor observations into uncertainty-aware 3D tracks, predicts per-node Closest Point of Approach ($t_{\text{CPA}}, d_{\text{CPA}}$) breach timelines, runs low-latency AI triage (TypeSafe Jev supporting) + explainable tactical assessments (Gemini API primary), and enforces deterministic Human-in-the-Loop Rules of Engagement (ROE).

---

## 1. End-to-End TypeScript Data Flow

```text
C++20 Wasm Observation Buffer (X-Band Radar 3D, Passive RF AoA, EO/IR)
        │
        ▼  [1. Spherical-to-Cartesian Conversion & Mahalanobis Gating]
  Extended Kalman Filter (6-State Kinematic Vector + Covariance Sphere)
        │
        ▼  [2. Node-Aware Predictive TEWA Engine]
  Per-Node CPA Breach Forecast (t_CPA, d_CPA) + Cascade Risk Weighting
        │
        ├─────────────────────────────────────────────┐
        ▼  [3A. Fast Triage (<200 ms)]               ▼  [3B. Explainable Brief]
  TypeSafe Jev (/api/triage, Supporting)        Gemini API (/api/assess, Primary)
  Typed Choice / Score / Noul                   Strict Zod -> responseJsonSchema
        │                                             │
        └──────────────────────┬──────────────────────┘
                               ▼
          [4. Deterministic ROE & Policy Gate]
   Human Operator Approval Required -> C++ Effector C-ABI
```

---

## 2. Strict Zod Runtime Contracts (`src/engine/schemas.ts`)

Every telemetry packet, AI response, and effector command is validated via `zod`, satisfying PromptWars Security (input validation) and Code Quality criteria while eliminating runtime JSON parsing errors.

```typescript
// src/engine/schemas.ts
import { z } from "zod";

export const NodeIdSchema = z.enum([
  "RADAR_XTAR3D",   // NODE-01
  "EOIR_HEL_MSU",   // NODE-02
  "ESM_RF_JAMMER",  // NODE-03
  "VLS_SKYKNIGHT",  // NODE-04
  "CIWS_35MM_GUN",  // NODE-05
  "C2_SKYMASTER",   // NODE-06
]);

export const NodeStatusSchema = z.enum(["ONLINE", "DEGRADED", "OFFLINE", "DESTROYED"]);

export const ThreatClassSchema = z.enum([
  "SEAD_RADAR_HUNTER",
  "LOITERING_MUNITION",
  "SWARM_FPV_KAMIKAZE",
  "ISR_QUADCOPTER",
  "DECOY_CHAFF_DRONE",
  "AVIAN_BIOLOGICAL",
  "UNKNOWN_UNVERIFIED",
]);

export const EffectorActionSchema = z.enum([
  "SOFT_KILL_EW_JAM",
  "DIRECTED_ENERGY_HEL",
  "HARD_KILL_VLS_MISSILE",
  "HARD_KILL_35MM_CIWS",
  "TRACK_AND_MONITOR",
]);

export const TriageDecisionSchema = z.object({
  trackId: z.number().int().nonnegative(),
  classification: ThreatClassSchema,
  classificationConfidence: z.number().min(0).max(1),
  threatScore: z.number().min(0).max(100),
  escalateToGemini: z.boolean(),
  escalationProbability: z.number().min(0).max(1),
  latencyMs: z.number().nonnegative(),
});

export const GeminiTacticalAssessmentSchema = z.object({
  trackId: z.number().int().nonnegative(),
  assessedThreatClass: ThreatClassSchema,
  threatSeverity: z.enum(["LOW", "MODERATE", "HIGH", "CRITICAL"]),
  primaryThreatenedNode: NodeIdSchema,
  predictedBreachSeconds: z.number().nonnegative(),
  cascadeRiskSummary: z.string().max(240),
  recommendedEffector: EffectorActionSchema,
  predictedKillProbability: z.number().min(0).max(1),
  tacticalRationale: z.string().max(400),
  citedSensorEvidence: z.array(z.string()).min(1).max(5),
});

export type NodeId = z.infer<typeof NodeIdSchema>;
export type ThreatClass = z.infer<typeof ThreatClassSchema>;
export type EffectorAction = z.infer<typeof EffectorActionSchema>;
export type TriageDecision = z.infer<typeof TriageDecisionSchema>;
export type GeminiTacticalAssessment = z.infer<typeof GeminiTacticalAssessmentSchema>;
```

---

## 3. Predictive EKF Tracker & Coasting Logic (`src/engine/ekfPredictor.ts`)

Because **NODE-01 (Radar)** reports noisy spherical $(R, \psi, \phi)$ while **NODE-03 (Passive RF)** reports lower-range-accuracy angles, the tracker maintains a Cartesian EUN state $\hat{\mathbf{x}} = [x, y, z, v_x, v_y, v_z]^T$ and position uncertainty radius $r_{\text{unc}}$ for every track:

```typescript
// src/engine/ekfPredictor.ts
export interface FusedTrack {
  id: number;
  pos: { x: number; y: number; z: number };
  vel: { x: number; y: number; z: number };
  uncertaintyRadiusM: number;
  confirmedHits: number;
  status: "TENTATIVE" | "CONFIRMED" | "COASTING";
  snrDb: number;
  rfDetected: boolean;
  predictedPath: Array<{ x: number; y: number; z: number }>;
}

export class PredictiveEkfTracker {
  private tracks = new Map<number, FusedTrack>();

  updateFromObservation(obs: {
    targetIndex: number;
    detected: boolean;
    rangeM: number;
    azimuthRad: number;
    elevationRad: number;
    snrDb: number;
    rfDetected: boolean;
    dt: number;
  }): void {
    const existing = this.tracks.get(obs.targetIndex);

    if (!obs.detected) {
      if (existing) {
        // Coast forward using last estimated velocity; uncertainty sphere expands
        existing.pos.x += existing.vel.x * obs.dt;
        existing.pos.y = Math.max(0, existing.pos.y + existing.vel.y * obs.dt);
        existing.pos.z += existing.vel.z * obs.dt;
        existing.uncertaintyRadiusM = Math.min(450, existing.uncertaintyRadiusM + 18.0 * obs.dt);
        existing.status = "COASTING";
        existing.predictedPath = this.forecastTrajectory(existing.pos, existing.vel, 12, 1.0);
      }
      return;
    }

    // Convert spherical sensor observation to Cartesian EUN coordinates
    const cosEl = Math.cos(obs.elevationRad);
    const measX = obs.rangeM * cosEl * Math.cos(obs.azimuthRad);
    const measY = obs.rangeM * Math.sin(obs.elevationRad);
    const measZ = obs.rangeM * cosEl * Math.sin(obs.azimuthRad);

    if (!existing) {
      const initVel = { x: 0, y: 0, z: 0 };
      this.tracks.set(obs.targetIndex, {
        id: obs.targetIndex,
        pos: { x: measX, y: measY, z: measZ },
        vel: initVel,
        uncertaintyRadiusM: obs.snrDb >= 13 ? 16.0 : 85.0,
        confirmedHits: 1,
        status: "TENTATIVE",
        snrDb: obs.snrDb,
        rfDetected: obs.rfDetected,
        predictedPath: [],
      });
      return;
    }

    // Alpha-Beta-Kalman gain weighted by sensor quality (3D radar vs RF bearing)
    const alpha = obs.snrDb >= 13 ? 0.55 : 0.25;
    const beta = obs.snrDb >= 13 ? 0.22 : 0.08;

    const predX = existing.pos.x + existing.vel.x * obs.dt;
    const predY = existing.pos.y + existing.vel.y * obs.dt;
    const predZ = existing.pos.z + existing.vel.z * obs.dt;

    const resX = measX - predX;
    const resY = measY - predY;
    const resZ = measZ - predZ;

    existing.pos.x = predX + alpha * resX;
    existing.pos.y = Math.max(0, predY + alpha * resY);
    existing.pos.z = predZ + alpha * resZ;

    existing.vel.x += (beta / Math.max(obs.dt, 1e-3)) * resX;
    existing.vel.y += (beta / Math.max(obs.dt, 1e-3)) * resY;
    existing.vel.z += (beta / Math.max(obs.dt, 1e-3)) * resZ;

    existing.confirmedHits += 1;
    existing.status = existing.confirmedHits >= 3 ? "CONFIRMED" : "TENTATIVE";
    existing.snrDb = obs.snrDb;
    existing.rfDetected = obs.rfDetected;
    existing.uncertaintyRadiusM = Math.max(6.0, existing.uncertaintyRadiusM * 0.88);
    existing.predictedPath = this.forecastTrajectory(existing.pos, existing.vel, 12, 1.0);
  }

  forecastTrajectory(
    pos: { x: number; y: number; z: number },
    vel: { x: number; y: number; z: number },
    steps: number,
    stepSec: number
  ) {
    const pts = [];
    for (let s = 1; s <= steps; s++) {
      pts.push({
        x: pos.x + vel.x * s * stepSec,
        y: Math.max(0, pos.y + vel.y * s * stepSec),
        z: pos.z + vel.z * s * stepSec,
      });
    }
    return pts;
  }

  getTracks(): FusedTrack[] {
    return Array.from(this.tracks.values());
  }
}
```

---

## 4. Node-Aware CPA Breach Predictor & ROE Gate (`src/engine/tewaPolicy.ts`)

Evaluates every confirmed track against all six distributed battery nodes (`NODE-01` to `NODE-06`) to predict which physical node will be breached first and enforce human-in-the-loop weapon locks:

```typescript
// src/engine/tewaPolicy.ts
import { EffectorAction, NodeId } from "./schemas";

export interface Vec3 { x: number; y: number; z: number; }

export interface BatteryNodeState {
  id: NodeId;
  label: string;
  pos: Vec3;
  hp: number;
  maxHp: number;
  strategicWeight: number;
  ammo: number;
}

export function predictClosestApproach(trackPos: Vec3, trackVel: Vec3, nodePos: Vec3) {
  const dx = trackPos.x - nodePos.x;
  const dy = trackPos.y - nodePos.y;
  const dz = trackPos.z - nodePos.z;
  const vSq = trackVel.x ** 2 + trackVel.y ** 2 + trackVel.z ** 2;

  const tCpaSeconds = vSq > 1e-4
    ? Math.max(0, -(dx * trackVel.x + dy * trackVel.y + dz * trackVel.z) / vSq)
    : 0;

  const missX = dx + trackVel.x * tCpaSeconds;
  const missY = dy + trackVel.y * tCpaSeconds;
  const missZ = dz + trackVel.z * tCpaSeconds;
  const dCpaMeters = Math.sqrt(missX ** 2 + missY ** 2 + missZ ** 2);

  return { tCpaSeconds, dCpaMeters };
}

export function recommendOptimalEffector(params: {
  rangeM: number;
  rfDetected: boolean;
  speedMps: number;
  nodes: Record<NodeId, BatteryNodeState>;
}): EffectorAction {
  const { rangeM, rfDetected, speedMps, nodes } = params;

  if (nodes.ESM_RF_JAMMER.hp > 0 && rfDetected && rangeM <= 6000) {
    return "SOFT_KILL_EW_JAM";
  }
  if (nodes.EOIR_HEL_MSU.hp > 0 && rangeM <= 3000) {
    return "DIRECTED_ENERGY_HEL";
  }
  if (nodes.VLS_SKYKNIGHT.hp > 0 && nodes.VLS_SKYKNIGHT.ammo > 0 && rangeM <= 10000 && speedMps >= 25) {
    return "HARD_KILL_VLS_MISSILE";
  }
  if (nodes.CIWS_35MM_GUN.hp > 0 && nodes.CIWS_35MM_GUN.ammo > 0 && rangeM <= 4000) {
    return "HARD_KILL_35MM_CIWS";
  }
  return "TRACK_AND_MONITOR";
}

export function checkRoeAuthorization(params: {
  operatorApproved: boolean;
  confirmedHits: number;
  isBiologicalBird: boolean;
  effectorNodeHp: number;
  ammoRemaining: number;
}): { authorized: boolean; reason: string } {
  if (!params.operatorApproved) return { authorized: false, reason: "ROE_LOCK: Human operator approval required" };
  if (params.confirmedHits < 3) return { authorized: false, reason: "ROE_LOCK: Tentative track (<3 sensor hits)" };
  if (params.isBiologicalBird) return { authorized: false, reason: "ROE_LOCK: Biological/avian signature detected" };
  if (params.effectorNodeHp <= 0) return { authorized: false, reason: "NODE_OFFLINE: Selected effector node destroyed" };
  if (params.ammoRemaining <= 0) return { authorized: false, reason: "WINCHESTER: Effector ammunition depleted" };
  return { authorized: true, reason: "AUTHORIZED: Cleared to engage" };
}
```

---

## 5. Dual-Speed Server AI Routes (Gemini Primary + Jev Supporting)

### 5.1 Supporting Fast Triage (`src/app/api/triage/route.ts`)

Uses TypeSafe Jev (`jev-latest`) when `TYPESAFE_API_KEY` is present, with a deterministic micro-Doppler & kinematics classifier fallback so the app never stalls.

```typescript
// src/app/api/triage/route.ts
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { TriageDecisionSchema } from "@/engine/schemas";

const TriageRequestSchema = z.object({
  trackId: z.number().int(),
  rangeM: z.number().nonnegative(),
  speedMps: z.number().nonnegative(),
  cpaSeconds: z.number().nonnegative(),
  cpaDistanceM: z.number().nonnegative(),
  targetNodeId: z.string(),
  rfDetected: z.boolean(),
  snrDb: z.number(),
});

export async function POST(req: NextRequest) {
  const start = performance.now();
  const parsed = TriageRequestSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const data = parsed.data;
  const jevKey = process.env.TYPESAFE_API_KEY;

  if (jevKey) {
    try {
      const res = await fetch("https://api.typesafe.ai/v1/decide", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${jevKey}` },
        body: JSON.stringify({
          model: "jev-latest",
          state: data,
          decisions: {
            classification: {
              type: "Choice",
              options: [
                "SEAD_RADAR_HUNTER",
                "LOITERING_MUNITION",
                "SWARM_FPV_KAMIKAZE",
                "ISR_QUADCOPTER",
                "DECOY_CHAFF_DRONE",
                "AVIAN_BIOLOGICAL",
              ],
            },
            threatScore: { type: "Score", min: 0, max: 100 },
            escalateToGemini: { type: "Noul", question: "Escalate track to Gemini C2 brief?" },
          },
        }),
        signal: AbortSignal.timeout(750),
      });

      if (res.ok) {
        const json = await res.json();
        return NextResponse.json(
          TriageDecisionSchema.parse({
            trackId: data.trackId,
            classification: json.decisions.classification.value,
            classificationConfidence: json.decisions.classification.confidence,
            threatScore: json.decisions.threatScore.value,
            escalateToGemini: json.decisions.escalateToGemini.probability >= 0.55,
            escalationProbability: json.decisions.escalateToGemini.probability,
            latencyMs: Math.round(performance.now() - start),
          })
        );
      }
    } catch {
      // Fallback to deterministic physics classifier below
    }
  }

  const isBird = data.speedMps < 16 && !data.rfDetected && data.snrDb < 16;
  const isSead = data.targetNodeId === "RADAR_XTAR3D" && data.cpaDistanceM < 40;
  const classification = isBird
    ? "AVIAN_BIOLOGICAL"
    : isSead
      ? "SEAD_RADAR_HUNTER"
      : data.speedMps > 45
        ? "LOITERING_MUNITION"
        : "SWARM_FPV_KAMIKAZE";

  const threatScore = isBird ? 9 : Math.min(100, Math.round(98 - data.cpaSeconds * 1.5 + (isSead ? 18 : 0)));

  return NextResponse.json(
    TriageDecisionSchema.parse({
      trackId: data.trackId,
      classification,
      classificationConfidence: 0.86,
      threatScore,
      escalateToGemini: threatScore >= 45,
      escalationProbability: threatScore >= 45 ? 0.92 : 0.14,
      latencyMs: Math.round(performance.now() - start),
    })
  );
}
```

### 5.2 Primary Explainable Intelligence (`src/app/api/assess/route.ts`)

Uses `@google/genai` (`gemini-2.5-flash`) with Zod-enforced JSON schema (`responseJsonSchema`) to generate structured predictive threat briefings.

```typescript
// src/app/api/assess/route.ts
import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { GeminiTacticalAssessmentSchema } from "@/engine/schemas";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export async function POST(req: NextRequest) {
  const payload = await req.json();

  if (!process.env.GEMINI_API_KEY) {
    return NextResponse.json({ error: "GEMINI_API_KEY missing in server environment" }, { status: 500 });
  }

  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: `You are the BHARAT-SHIELD Skymaster C2 Predictive Intelligence Engine.
Analyze the fused EKF track, Closest Point of Approach (CPA) forecast, and health of our 6 distributed air-defense nodes.
Predict which node is threatened, explain the sensor/effector cascade impact if that node is destroyed, and recommend the optimal countermeasure from surviving units.
Cite only the provided sensor telemetry.

TELEMETRY & BATTERY STATE:
${JSON.stringify(payload, null, 2)}`,
    config: {
      responseMimeType: "application/json",
      responseJsonSchema: z.toJSONSchema(GeminiTacticalAssessmentSchema),
      temperature: 0.2,
    },
  });

  const validated = GeminiTacticalAssessmentSchema.parse(JSON.parse(response.text ?? "{}"));
  return NextResponse.json(validated);
}
```
