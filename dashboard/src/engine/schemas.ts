import { z } from "zod";

export const AiSourceSchema = z.enum(["gemini", "nvidia-nim", "deterministic-fallback"]);

export const NodeIdSchema = z.enum([
  "RADAR_XTAR3D", // NODE-01
  "EOIR_HEL_MSU", // NODE-02
  "ESM_RF_JAMMER", // NODE-03
  "VLS_SKYKNIGHT", // NODE-04
  "CIWS_35MM_GUN", // NODE-05
  "C2_SKYMASTER", // NODE-06
]);

export const NodeStatusSchema = z.enum([
  "ONLINE",
  "DEGRADED",
  "OFFLINE",
  "DESTROYED",
]);

export const ThreatClassSchema = z.enum([
  "SEAD_RADAR_HUNTER",
  "LOITERING_MUNITION",
  "SWARM_FPV_KAMIKAZE",
  "ISR_QUADCOPTER",
  "DECOY_CHAFF_DRONE",
  "AVIAN_BIOLOGICAL",
  "CIVIL_IFF_AIRCRAFT",
  "UNKNOWN_UNVERIFIED",
]);

export const RaidDoctrineSchema = z.enum([
  "SEAD_HUNTER",
  "DARK_SWARM",
  "DECOY_FEINT",
  "CIVIL_IFF",
]);

export const EffectorActionSchema = z.enum([
  "SOFT_KILL_EW_JAM",
  "OPTICAL_DAZZLE",
  "DIRECTED_ENERGY_HEL",
  "HARD_KILL_VLS_MISSILE",
  "HARD_KILL_35MM_CIWS",
  "TRACK_AND_MONITOR",
]);

export const TriageRequestSchema = z.object({
  seq: z.number().int().nonnegative().optional(),
  trackId: z.number().int().nonnegative(),
  rangeM: z.number().nonnegative(),
  speedMps: z.number().nonnegative(),
  cpaSeconds: z.number().nonnegative(),
  cpaDistanceM: z.number().nonnegative(),
  targetNodeId: NodeIdSchema,
  rfDetected: z.boolean(),
  snrDb: z.number(),
  trackStatus: z.enum(["TENTATIVE", "CONFIRMED", "COASTING"]).optional(),
  uncertaintyRadiusM: z.number().nonnegative().optional(),
  opticalBirdHint: z.boolean().optional(),
});

export const ProbabilitySchema = z.preprocess(
  (val) => (typeof val === "number" && val > 1 && val <= 100 ? val / 100 : val),
  z.number().min(0).max(1)
);

export const NimRawTriageSchema = z.object({
  classification: ThreatClassSchema,
  threatScore: z.number().min(0).max(100),
  escalateToAssess: z.boolean(),
  confidence: ProbabilitySchema,
});

export const TriageDecisionSchema = z.object({
  seq: z.number().int().nonnegative().optional(),
  trackId: z.number().int().nonnegative(),
  classification: ThreatClassSchema,
  classificationConfidence: z.number().min(0).max(1),
  threatScore: z.number().min(0).max(100),
  escalateToAssess: z.boolean(),
  escalationProbability: z.number().min(0).max(1),
  latencyMs: z.number().nonnegative(),
  aiSource: AiSourceSchema.optional(),
  modelUsed: z.string().optional(),
  rateLimited: z.boolean().optional(),
  generatedAtIso: z.string().optional(),
});

export const AssessRequestSchema = z.object({
  seq: z.number().int().nonnegative().optional(),
  trackId: z.number().int().nonnegative(),
  rangeM: z.number().nonnegative(),
  speedMps: z.number().nonnegative(),
  uncertaintyRadiusM: z.number().nonnegative(),
  trackStatus: z.enum(["TENTATIVE", "CONFIRMED", "COASTING"]),
  snrDb: z.number(),
  rfDetected: z.boolean(),
  eoirDetected: z.boolean(),
  opticalBirdHint: z.boolean().optional(),
  primaryThreatenedNode: NodeIdSchema,
  predictedBreachSeconds: z.number().nonnegative(),
  predictedMissDistanceM: z.number().nonnegative(),
  recommendedEffector: EffectorActionSchema,
  predictedPk: z.number().min(0).max(1),
  triageClassification: ThreatClassSchema.optional(),
  nodes: z.array(
    z.object({
      id: NodeIdSchema,
      hp: z.number().nonnegative(),
      maxHp: z.number().positive(),
      status: NodeStatusSchema,
      ammo: z.number().int().nonnegative(),
    })
  ),
});

export const TacticalAssessmentSchema = z.object({
  trackId: z.number().int().nonnegative(),
  assessedThreatClass: ThreatClassSchema,
  threatSeverity: z.enum(["LOW", "MODERATE", "HIGH", "CRITICAL"]),
  primaryThreatenedNode: NodeIdSchema,
  predictedBreachSeconds: z.number().nonnegative(),
  cascadeRiskSummary: z.string().max(240),
  recommendedEffector: EffectorActionSchema,
  predictedKillProbability: ProbabilitySchema,
  tacticalRationale: z.string().max(400),
  citedSensorEvidence: z.array(z.string()).min(1).max(5),
});

export const AssessApiResponseSchema = TacticalAssessmentSchema.extend({
  seq: z.number().int().nonnegative().optional(),
  aiSource: AiSourceSchema,
  aiNote: z.string().optional(),
  modelUsed: z.string().optional(),
  rateLimited: z.boolean().optional(),
  latencyMs: z.number().nonnegative(),
  generatedAtIso: z.string().optional(),
  counterfactualFlip: z.string().max(240).optional(),
  conformalCoverage: z.number().min(0).max(1).optional(),
});

export const CivilAircraftSchema = z.object({
  icao24: z.string().min(1).max(16),
  callsign: z.string().min(1).max(16),
  x: z.number(),
  y: z.number(),
  z: z.number(),
  vx: z.number(),
  vz: z.number(),
  altitudeM: z.number().nonnegative(),
  speedMps: z.number().nonnegative(),
});

export const EnvironmentFeedSchema = z.object({
  locationName: z.string(),
  temperatureC: z.number(),
  humidityPct: z.number().min(0).max(100),
  windSpeedMps: z.number().nonnegative(),
  windDirDeg: z.number().min(0).max(360),
  fogDensity: z.number().min(0).max(1),
  weatherSource: z.enum(["open-meteo", "raipur-fallback"]),
  adsbSource: z.enum(["adsb-lol", "raipur-replay-fallback"]),
  civilAircraft: z.array(CivilAircraftSchema),
  fetchedAtIso: z.string(),
});

export const WhatIfRequestSchema = z.object({
  prompt: z.string().min(3).max(280),
  currentFogDensity: z.number().min(0).max(1).optional(),
  currentWindMps: z.number().nonnegative().optional(),
  currentScene: z
    .object({
      simTimeSec: z.number().nonnegative(),
      seed: z.number().int(),
      nodes: z
        .array(
          z.object({
            instanceId: z.string().min(1).max(48),
            kind: NodeIdSchema,
            x: z.number(),
            y: z.number(),
            z: z.number(),
            hp: z.number().nonnegative(),
            maxHp: z.number().positive(),
            ammo: z.number().int().nonnegative(),
          })
        )
        .max(16),
      aircraft: z
        .array(
          z.object({
            idx: z.number().int().nonnegative(),
            kind: z.enum(["DRONE", "AVIAN", "CIVIL"]),
            x: z.number(),
            y: z.number(),
            z: z.number(),
            vx: z.number(),
            vy: z.number(),
            vz: z.number(),
            status: z.number().int(),
          })
        )
        .max(64),
      fogDensity: z.number().min(0).max(1),
      windSpeedMps: z.number().min(0).max(40),
      windDirDeg: z.number().min(0).max(360),
    })
    .optional(),
});

export const ScenarioEditPlanSchema = z.object({
  nodeCounts: z
    .array(
      z.object({
        kind: NodeIdSchema,
        count: z.number().int().min(1).max(16),
      })
    )
    .max(6)
    .default([]),
  aircraftCounts: z
    .array(
      z.object({
        kind: z.enum(["DRONE", "AVIAN", "CIVIL"]),
        count: z.number().int().min(0).max(64),
      })
    )
    .max(3)
    .default([]),
  nodePositions: z
    .array(
      z.object({
        kind: NodeIdSchema,
        positions: z
          .array(z.object({ x: z.number().min(-12000).max(12000), z: z.number().min(-12000).max(12000) }))
          .max(16),
      })
    )
    .max(6)
    .default([]),
  aircraftApproachDirectionDeg: z.number().min(0).max(360).nullable().default(null),
  fogDensity: z.number().min(0).max(1).nullable().default(null),
  windSpeedMps: z.number().min(0).max(40).nullable().default(null),
  rationale: z.string().min(1).max(320),
  clarification: z.string().max(240).optional(),
  aiSource: AiSourceSchema,
  modelUsed: z.string().optional(),
  generatedAtIso: z.string().optional(),
});

export const WhatIfPerturbationSchema = z.object({
  scenarioPrompt: z.string(),
  disabledNodes: z.array(NodeIdSchema).max(6),
  fogOverride: z.number().min(0).max(1).nullable(),
  windSpeedOverrideMps: z.number().min(0).max(40).nullable(),
  vlsAmmoOverride: z.number().int().min(0).max(12).nullable(),
  roeHouseWeight: z.number().min(0.1).max(10).default(1.0),
  rationale: z.string().max(320),
  aiSource: AiSourceSchema,
  modelUsed: z.string().optional(),
  generatedAtIso: z.string().optional(),
});

export const ClassifyRequestSchema = z.object({
  trackId: z.number().int().nonnegative(),
  rangeM: z.number().nonnegative(),
  speedMps: z.number().nonnegative(),
  altitudeM: z.number().nonnegative(),
  closingSpeedMps: z.number().nonnegative().optional(),
  rcsM2: z.number().nonnegative(),
  rfWatts: z.number().nonnegative(),
  snrDb: z.number(),
  maneuverProbability: z.number().min(0).max(1),
  acousticHz: z.number().nonnegative().optional(),
  terrainMasked: z.boolean().optional(),
  iffTransponder: z.boolean().default(false),
  radialAccelMps2: z.number().nonnegative().optional(),
});

export const ClassifyResponseSchema = z.object({
  trackId: z.number().int().nonnegative(),
  doctrine: RaidDoctrineSchema,
  confidence: z.number().min(0).max(1),
  probabilities: z.record(RaidDoctrineSchema, z.number().min(0).max(1)),
  runtime: z.enum(["cloudrun-onnxruntime", "ts-onnx-weights-fallback"]),
  latencyMs: z.number().nonnegative(),
});

export const SensorCsvRowSchema = z.object({
  x: z.number().min(-12000).max(12000),
  y: z.number().min(2).max(12000),
  z: z.number().min(-12000).max(12000),
  vx: z.number().min(-350).max(350),
  vy: z.number().min(-120).max(120),
  vz: z.number().min(-350).max(350),
  rcsM2: z.number().min(0.001).max(20),
  rfWatts: z.number().min(0).max(500),
  warheadKg: z.number().min(0).max(100),
  iffConfirmed: z.boolean().optional(),
});

export const DroneRfPolarRowSchema = z.object({
  timestamp: z.number().nonnegative().default(0),
  trackId: z.number().int().nonnegative(),
  rangeM: z.number().min(30).max(12000),
  azRad: z.number().min(-6.3).max(6.3),
  elRad: z.number().min(0.01).max(1.56),
  snrDb: z.number().min(-20).max(80),
  rfPowerW: z.number().min(0).max(500),
  acousticHz: z.number().min(0).max(2000),
});

export type AiSource = z.infer<typeof AiSourceSchema>;
export type NodeId = z.infer<typeof NodeIdSchema>;
export type NodeStatus = z.infer<typeof NodeStatusSchema>;
export type ThreatClass = z.infer<typeof ThreatClassSchema>;
export type RaidDoctrine = z.infer<typeof RaidDoctrineSchema>;
export type EffectorAction = z.infer<typeof EffectorActionSchema>;
export type TriageRequest = z.infer<typeof TriageRequestSchema>;
export type TriageDecision = z.infer<typeof TriageDecisionSchema>;
export type AssessRequest = z.infer<typeof AssessRequestSchema>;
export type TacticalAssessment = z.infer<typeof TacticalAssessmentSchema>;
export type AssessApiResponse = z.infer<typeof AssessApiResponseSchema>;
export type CivilAircraft = z.infer<typeof CivilAircraftSchema>;
export type EnvironmentFeed = z.infer<typeof EnvironmentFeedSchema>;
export type WhatIfRequest = z.infer<typeof WhatIfRequestSchema>;
export type WhatIfPerturbation = z.infer<typeof WhatIfPerturbationSchema>;
export type ScenarioEditPlan = z.infer<typeof ScenarioEditPlanSchema>;
export type ClassifyRequest = z.infer<typeof ClassifyRequestSchema>;
export type ClassifyResponse = z.infer<typeof ClassifyResponseSchema>;
export type SensorCsvRow = z.infer<typeof SensorCsvRowSchema>;
export type DroneRfPolarRow = z.infer<typeof DroneRfPolarRowSchema>;
