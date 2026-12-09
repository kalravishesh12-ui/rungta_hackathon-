import { NextRequest, NextResponse } from "next/server";
import { callGeminiJson } from "@/engine/geminiClient";
import { callNvidiaNemotronJson } from "@/engine/nvidiaNim";
import {
  AssessApiResponseSchema,
  AssessRequestSchema,
  TacticalAssessmentSchema,
  type AssessRequest,
  type ThreatClass,
} from "@/engine/schemas";
import { describeCascadeImpact } from "@/engine/tewaPolicy";

const ASSESS_SYSTEM_PROMPT = `You are the BHARAT-SHIELD Skymaster C2 Predictive Intelligence Engine.
Evaluate the fused EKF track telemetry, Closest Point of Approach (CPA) forecast, and health of the 6 distributed air-defense nodes.
Predict which node is threatened, summarize the sensor/effector cascade impact if damaged, and recommend the optimal countermeasure from surviving units.
Cite ONLY values present in the input telemetry.
Respond ONLY with valid JSON containing exact keys:
- "trackId": integer matching input trackId
- "assessedThreatClass": "SEAD_RADAR_HUNTER" | "LOITERING_MUNITION" | "SWARM_FPV_KAMIKAZE" | "ISR_QUADCOPTER" | "DECOY_CHAFF_DRONE" | "AVIAN_BIOLOGICAL" | "UNKNOWN_UNVERIFIED"
- "threatSeverity": "LOW" | "MODERATE" | "HIGH" | "CRITICAL"
- "primaryThreatenedNode": "RADAR_XTAR3D" | "EOIR_HEL_MSU" | "ESM_RF_JAMMER" | "VLS_SKYKNIGHT" | "CIWS_35MM_GUN" | "C2_SKYMASTER"
- "predictedBreachSeconds": non-negative number
- "cascadeRiskSummary": string (max 240 chars)
- "recommendedEffector": "SOFT_KILL_EW_JAM" | "DIRECTED_ENERGY_HEL" | "HARD_KILL_VLS_MISSILE" | "HARD_KILL_35MM_CIWS" | "TRACK_AND_MONITOR"
- "predictedKillProbability": number 0..1
- "tacticalRationale": string (max 400 chars)
- "citedSensorEvidence": array of 1 to 5 short strings quoting sensor values`;

function buildCounterfactualFlip(payload: AssessRequest): string {
  if (payload.opticalBirdHint || payload.triageClassification === "AVIAN_BIOLOGICAL") {
    return "If kinematics turn hostile or warhead signature appears: re-evaluate HEL";
  }
  if (payload.recommendedEffector === "SOFT_KILL_EW_JAM") {
    return "If RF link drops or NODE-03 offline: switch to 30 kW HEL";
  }
  if (payload.recommendedEffector === "DIRECTED_ENERGY_HEL") {
    return "If fog > 70% or NODE-02 offline: switch to VLS / 35 mm CIWS";
  }
  if (payload.recommendedEffector === "HARD_KILL_VLS_MISSILE") {
    return "If NODE-04 VLS ammo < 1 or range < 3 km: switch to 30 kW HEL";
  }
  return "If civilian house enters CIWS backstop: escalate to 30 kW HEL";
}

function buildDeterministicAssessment(
  payload: AssessRequest,
  startMs: number,
  aiNote: string,
  rateLimited = false
) {
  const isBird =
    Boolean(payload.opticalBirdHint) ||
    payload.triageClassification === "AVIAN_BIOLOGICAL" ||
    (payload.speedMps < 16 && !payload.rfDetected && payload.snrDb < 16);

  let assessedThreatClass: ThreatClass =
    payload.triageClassification ?? "UNKNOWN_UNVERIFIED";
  if (isBird) {
    assessedThreatClass = "AVIAN_BIOLOGICAL";
  } else if (assessedThreatClass === "UNKNOWN_UNVERIFIED") {
    if (payload.primaryThreatenedNode === "RADAR_XTAR3D" && payload.rfDetected) {
      assessedThreatClass = "SEAD_RADAR_HUNTER";
    } else if (payload.speedMps > 45) {
      assessedThreatClass = "LOITERING_MUNITION";
    } else {
      assessedThreatClass = "SWARM_FPV_KAMIKAZE";
    }
  }

  const threatSeverity = isBird
    ? "LOW"
    : payload.predictedBreachSeconds <= 10 &&
        payload.predictedMissDistanceM <= 85
      ? "CRITICAL"
      : payload.predictedBreachSeconds <= 20
        ? "HIGH"
        : "MODERATE";

  const sensors: string[] = [];
  if (payload.snrDb >= 13)
    sensors.push(`X-TAR3D SNR ${payload.snrDb.toFixed(1)} dB`);
  if (payload.rfDetected) sensors.push("NODE-03 ESM passive RF lock");
  if (payload.eoirDetected) sensors.push("NODE-02 MSU EO/IR optical lock");
  if (sensors.length === 0) {
    sensors.push(
      `Track ${payload.trackStatus} (±${Math.round(payload.uncertaintyRadiusM)} m)`
    );
  }
  sensors.push(
    `Range ${Math.round(payload.rangeM)} m @ ${payload.speedMps.toFixed(1)} m/s`
  );
  sensors.push(
    `CPA ${payload.predictedBreachSeconds.toFixed(1)} s (${Math.round(payload.predictedMissDistanceM)} m)`
  );

  const cascadeRiskSummary = isBird
    ? "Biological avian track poses zero warhead threat; kinetic engagement locked out by ROE."
    : describeCascadeImpact(payload.primaryThreatenedNode).slice(0, 240);

  const tacticalRationale = isBird
    ? "MSU optical & kinematic profile matches low-RCS biological bird. Maintain TRACK_AND_MONITOR under ROE."
    : `Track-${String(payload.trackId).padStart(2, "0")} closes ${payload.primaryThreatenedNode} in ${payload.predictedBreachSeconds.toFixed(1)}s. ${payload.recommendedEffector} yields Pk ${(payload.predictedPk * 100).toFixed(0)}%.`;

  return AssessApiResponseSchema.parse({
    seq: payload.seq,
    trackId: payload.trackId,
    assessedThreatClass,
    threatSeverity,
    primaryThreatenedNode: payload.primaryThreatenedNode,
    predictedBreachSeconds: Number(payload.predictedBreachSeconds.toFixed(2)),
    cascadeRiskSummary,
    recommendedEffector: isBird
      ? "TRACK_AND_MONITOR"
      : payload.recommendedEffector,
    predictedKillProbability: isBird
      ? 0
      : Number(payload.predictedPk.toFixed(2)),
    tacticalRationale: tacticalRationale.slice(0, 400),
    citedSensorEvidence: sensors.slice(0, 5),
    aiSource: "deterministic-fallback",
    aiNote,
    rateLimited,
    latencyMs: Math.max(1, Math.round(performance.now() - startMs)),
    generatedAtIso: new Date().toISOString(),
    counterfactualFlip: buildCounterfactualFlip(payload),
    conformalCoverage: 0.9,
  });
}

export async function POST(req: NextRequest) {
  const start = performance.now();
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const parsed = AssessRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const payload = parsed.data;
  const { seq, ...telemetryForAi } = payload;

  const geminiResult = await callGeminiJson({
    systemPrompt: ASSESS_SYSTEM_PROMPT,
    userPayload: telemetryForAi,
    schema: TacticalAssessmentSchema,
    timeoutMs: 8000,
    maxTokens: 520,
    temperature: 0.2,
  });

  if (geminiResult.ok) {
    return NextResponse.json(
      AssessApiResponseSchema.parse({
        ...geminiResult.data,
        seq,
        aiSource: "gemini",
        modelUsed: geminiResult.model,
        rateLimited: false,
        latencyMs: Math.max(1, Math.round(performance.now() - start)),
        generatedAtIso: new Date().toISOString(),
        counterfactualFlip: buildCounterfactualFlip(payload),
        conformalCoverage: 0.9,
      })
    );
  }

  const nimResult = await callNvidiaNemotronJson({
    systemPrompt: ASSESS_SYSTEM_PROMPT,
    userPayload: telemetryForAi,
    schema: TacticalAssessmentSchema,
    timeoutMs: 8000,
    maxTokens: 520,
    temperature: 0.2,
  });

  if (nimResult.ok) {
    return NextResponse.json(
      AssessApiResponseSchema.parse({
        ...nimResult.data,
        seq,
        aiSource: "nvidia-nim",
        modelUsed: nimResult.model,
        rateLimited: false,
        latencyMs: Math.max(1, Math.round(performance.now() - start)),
        generatedAtIso: new Date().toISOString(),
        counterfactualFlip: buildCounterfactualFlip(payload),
        conformalCoverage: 0.9,
      })
    );
  }

  const fallbackNote =
    geminiResult.reason === "GEMINI_API_KEY not configured" &&
    nimResult.reason === "NVIDIA_NIM_API_KEY not configured"
      ? "GEMINI_API_KEY / NVIDIA_NIM_API_KEY not configured; displaying deterministic telemetry brief."
      : `Cloud AI unavailable (${nimResult.reason}); using deterministic C2 fallback.`;

  return NextResponse.json(
    buildDeterministicAssessment(
      payload,
      start,
      fallbackNote,
      geminiResult.rateLimited || nimResult.rateLimited
    )
  );
}
