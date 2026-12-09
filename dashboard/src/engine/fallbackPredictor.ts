import type { AssessApiResponse, AssessRequest, RaidDoctrine, TriageDecision, TriageRequest } from "./schemas";
import { classifyDoctrineDeterministic } from "./doctrineClassifier";
import { describeCascadeImpact } from "./tewaPolicy";

/**
 * Deterministic Comms-Denied / Edge-Only tactical reasoning predictor.
 */
export function buildDeterministicTriageBrief(req: TriageRequest): TriageDecision {
  const isBird = Boolean(req.opticalBirdHint) || (req.speedMps < 16 && !req.rfDetected && req.snrDb < 16);
  const isSead =
    !isBird &&
    (req.targetNodeId === "RADAR_XTAR3D" || req.targetNodeId === "ESM_RF_JAMMER") &&
    req.cpaDistanceM < 75 &&
    req.rfDetected;

  const classification = isBird
    ? "AVIAN_BIOLOGICAL"
    : isSead
      ? "SEAD_RADAR_HUNTER"
      : req.speedMps > 45
        ? "LOITERING_MUNITION"
        : "SWARM_FPV_KAMIKAZE";

  const threatScore = isBird
    ? 8
    : Math.max(20, Math.min(100, Math.round(96 - req.cpaSeconds * 1.4 + (isSead ? 15 : 0))));

  return {
    seq: req.seq,
    trackId: req.trackId,
    classification,
    classificationConfidence: 0.9,
    threatScore,
    escalateToAssess: !isBird && threatScore >= 45,
    escalationProbability: !isBird && threatScore >= 45 ? 0.91 : 0.12,
    latencyMs: 1,
    aiSource: "deterministic-fallback",
    modelUsed: "edge-comms-denied",
    rateLimited: false,
    generatedAtIso: new Date().toISOString(),
  };
}

export function buildDeterministicC2Brief(req: AssessRequest, note = "EDGE-ONLY Comms-Denied C++20 MCTS"): AssessApiResponse {
  const isBird = Boolean(req.opticalBirdHint) || req.triageClassification === "AVIAN_BIOLOGICAL";
  const isCivil = req.triageClassification === "CIVIL_IFF_AIRCRAFT";
  const assessedThreatClass = isCivil
    ? "CIVIL_IFF_AIRCRAFT"
    : isBird
      ? "AVIAN_BIOLOGICAL"
      : req.triageClassification ?? "SWARM_FPV_KAMIKAZE";

  const recommendedEffector = isCivil || isBird ? "TRACK_AND_MONITOR" : req.recommendedEffector;
  const counterfactualFlip = isCivil || isBird
    ? "If hostile kinematics or warhead payload confirmed: escalate to HEL"
    : recommendedEffector === "SOFT_KILL_EW_JAM"
      ? "If RF link goes silent or NODE-03 offline: switch to 30 kW HEL"
      : recommendedEffector === "HARD_KILL_VLS_MISSILE"
        ? "If NODE-04 VLS ammo < 1 or range < 3 km: switch to 30 kW HEL / CIWS"
        : "If NODE-02 obscured by fog > 70%: escalate to 35 mm AHEAD CIWS";

  return {
    seq: req.seq,
    trackId: req.trackId,
    assessedThreatClass,
    threatSeverity: isCivil || isBird ? "LOW" : req.predictedBreachSeconds <= 10 ? "CRITICAL" : "HIGH",
    primaryThreatenedNode: req.primaryThreatenedNode,
    predictedBreachSeconds: Number(req.predictedBreachSeconds.toFixed(2)),
    cascadeRiskSummary: describeCascadeImpact(req.primaryThreatenedNode).slice(0, 240),
    recommendedEffector,
    predictedKillProbability: isCivil || isBird ? 0 : req.predictedPk,
    tacticalRationale:
      isCivil || isBird
        ? `Track-${req.trackId + 1} cleared under GUARDIAN ROE (${assessedThreatClass}); hold fire.`
        : `EDGE MCTS routes ${recommendedEffector} vs Track-${req.trackId + 1} (${Math.round(req.rangeM)} m, CPA ${req.predictedBreachSeconds.toFixed(1)}s).`,
    citedSensorEvidence: [
      `Range ${Math.round(req.rangeM)} m`,
      `Speed ${req.speedMps.toFixed(1)} m/s`,
      req.rfDetected ? "ESM RF Active" : "RF Silent",
    ],
    aiSource: "deterministic-fallback",
    aiNote: note,
    modelUsed: "edge-comms-denied",
    rateLimited: false,
    latencyMs: 1,
    generatedAtIso: new Date().toISOString(),
    counterfactualFlip,
    conformalCoverage: 0.9,
  };
}

export function classifyEdgeDoctrine(params: {
  trackId: number;
  rangeM: number;
  speedMps: number;
  altitudeM: number;
  rcsM2: number;
  rfWatts: number;
  snrDb: number;
  maneuverProbability: number;
  acousticHz?: number;
  iffTransponder: boolean;
}): { doctrine: RaidDoctrine; confidence: number } {
  const out = classifyDoctrineDeterministic(params);
  return { doctrine: out.doctrine, confidence: out.confidence };
}
