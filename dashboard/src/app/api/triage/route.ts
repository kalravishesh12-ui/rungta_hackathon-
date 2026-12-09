import { NextRequest, NextResponse } from "next/server";
import { callGeminiJson } from "@/engine/geminiClient";
import { callNvidiaNemotronJson } from "@/engine/nvidiaNim";
import {
  NimRawTriageSchema,
  TriageDecisionSchema,
  TriageRequestSchema,
  type ThreatClass,
  type TriageRequest,
} from "@/engine/schemas";

const TRIAGE_SYSTEM_PROMPT = `Classify Counter-UAS sensor telemetry for a 6-node air defense battery.
Respond ONLY with valid JSON containing exact keys:
- "classification": one of "SEAD_RADAR_HUNTER" | "LOITERING_MUNITION" | "SWARM_FPV_KAMIKAZE" | "ISR_QUADCOPTER" | "DECOY_CHAFF_DRONE" | "AVIAN_BIOLOGICAL"
- "threatScore": integer or number 0..100
- "escalateToAssess": boolean (true if threatScore >= 45 and not biological)
- "confidence": decimal 0.0 to 1.0 (e.g. 0.92)`;

export function computeDeterministicTriage(
  data: TriageRequest,
  startMs: number,
  rateLimited = false
) {
  const isBird =
    Boolean(data.opticalBirdHint) ||
    (data.speedMps < 16 && !data.rfDetected && data.snrDb < 16);
  const isSead =
    !isBird &&
    (data.targetNodeId === "RADAR_XTAR3D" ||
      data.targetNodeId === "ESM_RF_JAMMER") &&
    data.cpaDistanceM < 75 &&
    data.rfDetected;

  let classification: ThreatClass;
  if (isBird) {
    classification = "AVIAN_BIOLOGICAL";
  } else if (isSead) {
    classification = "SEAD_RADAR_HUNTER";
  } else if (data.speedMps > 45) {
    classification = "LOITERING_MUNITION";
  } else if (!data.rfDetected && data.speedMps >= 20) {
    classification = "SWARM_FPV_KAMIKAZE";
  } else if (data.cpaDistanceM > 200 && data.speedMps < 25) {
    classification = "ISR_QUADCOPTER";
  } else {
    classification = "SWARM_FPV_KAMIKAZE";
  }

  const baseUrgency = Math.max(0, 98 - data.cpaSeconds * 1.5);
  const seadBonus = isSead ? 18 : 0;
  const c2Bonus =
    data.targetNodeId === "C2_SKYMASTER" && data.cpaDistanceM < 85 ? 12 : 0;
  const threatScore = isBird
    ? 8
    : Math.max(
        15,
        Math.min(100, Math.round(baseUrgency + seadBonus + c2Bonus))
      );

  const escalateToAssess = !isBird && threatScore >= 45;

  return TriageDecisionSchema.parse({
    seq: data.seq,
    trackId: data.trackId,
    classification,
    classificationConfidence: isBird ? 0.91 : 0.87,
    threatScore,
    escalateToAssess,
    escalationProbability: escalateToAssess ? 0.92 : 0.14,
    latencyMs: Math.max(1, Math.round(performance.now() - startMs)),
    aiSource: "deterministic-fallback",
    rateLimited,
    generatedAtIso: new Date().toISOString(),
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

  const parsed = TriageRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const { seq, ...telemetryForAi } = data;

  const geminiResult = await callGeminiJson({
    systemPrompt: TRIAGE_SYSTEM_PROMPT,
    userPayload: telemetryForAi,
    schema: NimRawTriageSchema,
    timeoutMs: 3500,
    maxTokens: 200,
    temperature: 0.1,
  });

  if (geminiResult.ok) {
    const { classification, threatScore, escalateToAssess, confidence } =
      geminiResult.data;
    return NextResponse.json(
      TriageDecisionSchema.parse({
        seq,
        trackId: data.trackId,
        classification,
        classificationConfidence: confidence,
        threatScore,
        escalateToAssess,
        escalationProbability: escalateToAssess
          ? Math.max(0.55, confidence)
          : Math.min(0.45, 1 - confidence),
        latencyMs: Math.max(1, Math.round(performance.now() - start)),
        aiSource: "gemini",
        modelUsed: geminiResult.model,
        rateLimited: false,
        generatedAtIso: new Date().toISOString(),
      })
    );
  }

  const nimResult = await callNvidiaNemotronJson({
    systemPrompt: TRIAGE_SYSTEM_PROMPT,
    userPayload: telemetryForAi,
    schema: NimRawTriageSchema,
    timeoutMs: 3500,
    maxTokens: 200,
    temperature: 0.1,
  });

  if (nimResult.ok) {
    const { classification, threatScore, escalateToAssess, confidence } =
      nimResult.data;
    return NextResponse.json(
      TriageDecisionSchema.parse({
        seq,
        trackId: data.trackId,
        classification,
        classificationConfidence: confidence,
        threatScore,
        escalateToAssess,
        escalationProbability: escalateToAssess
          ? Math.max(0.55, confidence)
          : Math.min(0.45, 1 - confidence),
        latencyMs: Math.max(1, Math.round(performance.now() - start)),
        aiSource: "nvidia-nim",
        modelUsed: nimResult.model,
        rateLimited: false,
        generatedAtIso: new Date().toISOString(),
      })
    );
  }

  return NextResponse.json(
    computeDeterministicTriage(
      data,
      start,
      geminiResult.rateLimited || nimResult.rateLimited
    )
  );
}
