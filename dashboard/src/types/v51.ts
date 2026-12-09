import type {
  BdaMetrics,
  EngagementLogEntry,
  VisualBurstEffect,
  WaveAfterActionSummary,
} from "@/engine/battlefieldSim";
import type { FusedTrack, Vec3 } from "@/engine/ekfPredictor";
import type { RlPolicyStats } from "@/engine/rlPolicy";
import type { ScenarioId } from "@/engine/scenarios";
import type {
  AiSource,
  AssessApiResponse,
  CivilAircraft,
  ClassifyResponse,
  EffectorAction,
  EnvironmentFeed,
  NodeId,
  NodeStatus,
  ThreatClass,
  TriageDecision,
  WhatIfPerturbation,
  ScenarioEditPlan,
} from "@/engine/schemas";
import type { CivilianHouseAabb, TimeOfDay } from "@/engine/terrain";
import type { BatteryNodeState, TrackTewaAssessment } from "@/engine/tewaPolicy";
import type {
  BatteryCounterfactualForecast,
  ConformalStatusSnapshot,
  InterceptorSnapshot,
  MctsPlanSnapshot,
  ParticleCloudSnapshot,
  ShadowWhatIfSnapshot,
  TruthTargetSnapshot,
} from "@/engine/wasmKernel";

export type V51AiSource = AiSource | "gemini";
export type OpticalShaderMode = "TACTICAL" | "FLIR_LWIR" | "NVG_PHOSPHOR";
export type CameraPovId =
  | "OVERVIEW"
  | "DRONE_FPV"
  | "ACTIVE_NODE_BORESIGHT"
  | "NODE_01"
  | "NODE_02"
  | "NODE_03"
  | "NODE_04"
  | "NODE_05"
  | "NODE_06";

export type SensorModality = "RADAR" | "ACOUSTIC" | "RF" | "EOIR";

export interface SensorDescriptor {
  id: string;
  nodeId: NodeId;
  modality: SensorModality;
  code: string;
  label: string;
  maxRangeM: number;
  fovDeg: number;
}

export const SENSOR_CATALOG: readonly SensorDescriptor[] = [
  {
    id: "RADAR_XTAR3D:RADAR",
    nodeId: "RADAR_XTAR3D",
    modality: "RADAR",
    code: "RAD",
    label: "X-TAR3D 3D Search Radar",
    maxRangeM: 12000,
    fovDeg: 360,
  },
  {
    id: "EOIR_HEL_MSU:EOIR",
    nodeId: "EOIR_HEL_MSU",
    modality: "EOIR",
    code: "EO",
    label: "MSU EO/IR + LWIR Turret",
    maxRangeM: 4500,
    fovDeg: 45,
  },
  {
    id: "ESM_RF_JAMMER:RF",
    nodeId: "ESM_RF_JAMMER",
    modality: "RF",
    code: "RF-0",
    label: "ESM Passive RF DF Array",
    maxRangeM: 8000,
    fovDeg: 360,
  },
  {
    id: "C2_SKYMASTER:ACOUSTIC",
    nodeId: "C2_SKYMASTER",
    modality: "ACOUSTIC",
    code: "ACO",
    label: "Skymaster Acoustic Mesh",
    maxRangeM: 2500,
    fovDeg: 360,
  },
] as const;

export type MilStdFrameShape =
  | "DIAMOND"
  | "RECTANGLE"
  | "CIRCLE"
  | "SQUARE"
  | "QUATREFOIL";

export interface MilStdAffiliationSpec {
  frame: MilStdFrameShape;
  textColor: string;
  strokeColor: string;
  threeDColor: string;
  glyph: string;
  outline: "SOLID" | "DASHED" | "DOTTED";
  label: string;
  cotType: string;
  lockBadge?: string;
}

export const MIL_STD_2525D_SPEC = {
  HOSTILE: {
    frame: "DIAMOND",
    textColor: "#FA999C",
    strokeColor: "#E76A6E",
    threeDColor: "#F43F5E",
    glyph: "▲",
    outline: "SOLID",
    label: "HOSTILE",
    cotType: "a-h-A-M-F-Q",
  } satisfies MilStdAffiliationSpec,
  FRIENDLY: {
    frame: "RECTANGLE",
    textColor: "#8ABBFF",
    strokeColor: "#4C90F0",
    threeDColor: "#3B82F6",
    glyph: "■",
    outline: "SOLID",
    label: "FRIEND",
    cotType: "a-f-G-U-C-A",
  } satisfies MilStdAffiliationSpec,
  CIVIL: {
    frame: "CIRCLE",
    textColor: "#72CA9B",
    strokeColor: "#32A467",
    threeDColor: "#10B981",
    glyph: "●",
    outline: "SOLID",
    label: "CIVIL",
    cotType: "a-f-A-C-F",
    lockBadge: "🔒 WEAPONS LOCKED",
  } satisfies MilStdAffiliationSpec,
  NEUTRAL: {
    frame: "SQUARE",
    textColor: "#72CA9B",
    strokeColor: "#32A467",
    threeDColor: "#10B981",
    glyph: "●",
    outline: "SOLID",
    label: "NEUTRAL",
    cotType: "a-n-A",
  } satisfies MilStdAffiliationSpec,
  UNKNOWN: {
    frame: "QUATREFOIL",
    textColor: "#FBD065",
    strokeColor: "#EC9A3C",
    threeDColor: "#F59E0B",
    glyph: "■",
    outline: "SOLID",
    label: "UNK",
    cotType: "a-u-A",
  } satisfies MilStdAffiliationSpec,
  OVERLAYS: {
    PREDICT: {
      textColor: "#8ABBFF",
      strokeColor: "#4C90F0",
      dashArray: "4 3",
      fillOpacity: 0.4,
      beliefCloudMaxOpacity: 0.55,
      label: "PRED",
      whatIfLabel: "WHAT-IF",
    },
    CAUTION: {
      textColor: "#FBB360",
      strokeColor: "#EC9A3C",
      threeDColor: "#FBBF24",
      threeDRgb: [0.98, 0.75, 0.14] as const,
      glyph: "◆",
      hatchAngleDeg: 45,
      labels: ["ROE", "SHADOW", "CHANGE", "STALE"] as const,
    },
  },
} as const;

export type SelectableEntityKind =
  | "track"
  | "node"
  | "house"
  | "civilFlight"
  | "sensor";

export type SingleSelectedEntity =
  | { kind: "track"; id: number }
  | { kind: "node"; id: NodeId }
  | { kind: "house"; id: number }
  | { kind: "civilFlight"; id: string }
  | { kind: "sensor"; id: string; nodeId: NodeId; modality: SensorModality };

export interface MultiSelectItem {
  kind: SelectableEntityKind;
  id: string | number;
}

export type SelectedEntity =
  | SingleSelectedEntity
  | { kind: "multi"; items: MultiSelectItem[] };

export type SelectionSource = "auto" | "manual";

export interface TopThreatCandidate {
  trackId: number;
  label: string;
  tCpaSeconds: number;
  cascadeScore: number;
  threatenedNodeCode: string;
}

export type ArmableEffectorKey =
  | "OPTICAL_DAZZLE"
  | "DIRECTED_ENERGY_HEL"
  | "HARD_KILL_VLS_MISSILE"
  | "HARD_KILL_35MM_CIWS"
  | "SOFT_KILL_EW_JAM";

export const EFFECTOR_HOTKEY_MAP: Readonly<
  Record<"1" | "2" | "3" | "4" | "5", ArmableEffectorKey>
> = {
  "1": "OPTICAL_DAZZLE",
  "2": "DIRECTED_ENERGY_HEL",
  "3": "HARD_KILL_VLS_MISSILE",
  "4": "HARD_KILL_35MM_CIWS",
  "5": "SOFT_KILL_EW_JAM",
};

export interface ArmedEffectorState {
  effector: ArmableEffectorKey;
  trackId: number;
  armedAtMs: number;
  expiresAtMs: number;
  remainingMs: number;
  roeAuthorized: boolean;
  roeReason: string;
}

export type OperatorAuditAction =
  | "ARM"
  | "CONFIRM"
  | "DISARM"
  | "AUTO_DISARM"
  | "ROE_VETO"
  | "RED_TEAM_MUTATION"
  | "SCENARIO_EDIT";

export interface OperatorAuditEntry {
  id: string;
  timestampIso: string;
  simTimeSec: number;
  action: OperatorAuditAction;
  trackId?: number;
  effector?: EffectorAction;
  nodeId?: NodeId;
  authorized: boolean;
  reason: string;
  operatorMode: "STANDARD";
}

export type NodeStateSnapshot = BatteryNodeState;

export interface TimelineTickEvent {
  id: string;
  simTimeSec: number;
  kind: "DETECTION" | "CUSUM_CHANGE" | "ROE_VETO" | "ENGAGEMENT" | "REGIME";
  trackId?: number;
  label: string;
  severity: "info" | "caution" | "critical";
}

export interface TrackHistoryFrame {
  simTimeSec: number;
  tracks: FusedTrack[];
  nodes: NodeStateSnapshot[];
  interceptors: InterceptorSnapshot[];
  events: TimelineTickEvent[];
}

export interface TrackTrailPoint {
  x: number;
  y: number;
  z: number;
  timeSec: number;
  coasting: boolean;
}

export type TimelineMode = "LIVE" | "HISTORICAL" | "PREDICTED" | "WHAT-IF";

export type NotificationTier = "critical" | "warning" | "info";

export interface NotificationItem {
  id: string;
  tier: NotificationTier;
  title: string;
  message: string;
  timestampIso: string;
  simTimeSec: number;
  sourceKey: string;
  coalescedCount: number;
  acknowledged: boolean;
  appearedAtMs: number;
  acknowledgedAtMs?: number;
  expiresAtMs: number | null;
  entityRef?: SingleSelectedEntity;
}

export type PipCorner =
  | "bottom-right"
  | "bottom-left"
  | "top-right"
  | "top-left";
export type PipMode = "DRONE_FPV" | "ACTIVE_NODE_BORESIGHT" | "OFF";

export interface PipLayoutState {
  corner: PipCorner;
  expanded: boolean;
  minimized: boolean;
  mode: PipMode;
  lastDazzleAnnouncement: string | null;
}

export type PerfTier = 0 | 1 | 2 | 3 | 4;

export interface PerfState {
  tier: PerfTier;
  fps: number;
  particleBudget: 2048 | 1024 | 512;
  ghostSamplingStep: 1 | 2;
  pipFpsCap: 60 | 15;
  degraded: boolean;
}

export interface LayerVisibilityState {
  radarCones: boolean;
  viewshedShadow: boolean;
  historyTrails: boolean;
  beliefClouds: boolean;
  predictedPaths: boolean;
  civilianHouses: boolean;
  civilTraffic: boolean;
  groundTruthBda: boolean;
  declutterLabels: boolean;
}

export type ToolDrawerId =
  | "layers"
  | "assets"
  | "data"
  | "analytics"
  | "redteam";
export type InspectorTabId =
  | "overview"
  | "evidence"
  | "timeline"
  | "provenance";

export type DataSourceId =
  | "wasm-kernel"
  | "environment-weather"
  | "adsb-iff"
  | "ai-triage"
  | "ai-assess"
  | "onnx-doctrine";

export type SourceFreshnessStatus =
  | "LIVE"
  | "STALE"
  | "DEGRADED"
  | "OFFLINE"
  | "CACHED";

export interface DataSourceHealth {
  id: DataSourceId;
  label: string;
  status: SourceFreshnessStatus;
  lastUpdatedMs: number;
  expectedIntervalMs: number;
  staleThresholdMs: number;
  isStale: boolean;
  cachedAtIso?: string;
  errorMessage?: string;
}

export interface SystemHealthState {
  kernelReady: boolean;
  kernelError: string | null;
  webglContextLost: boolean;
  edgeOnly: boolean;
  datalinkLatencyMs: number;
  sources: Record<DataSourceId, DataSourceHealth>;
  panelErrors: Partial<
    Record<ToolDrawerId | "inspector" | "whatif", string | null>
  >;
}

export interface ContextMenuState {
  open: boolean;
  screenX: number;
  screenY: number;
  entity: SingleSelectedEntity | null;
  worldPos: Vec3 | null;
}

export interface HoverEntityState {
  entity: SingleSelectedEntity;
  screenX: number;
  screenY: number;
  label: string;
  sublabel?: string;
}

export interface TrackCountdownSnapshot {
  tCpaSeconds: number | null;
  dCpaMeters: number | null;
  uncertaintyRadiusM: number;
  targetStatusObs: number;
}

export interface CountdownSlice {
  simTimeSec: number;
  waveCountdownSec: number | null;
  armedRemainingMs: number;
  trackCountdowns: Record<number, TrackCountdownSnapshot>;
}

export interface TelemetrySlice {
  ready: boolean;
  waveNumber: number;
  scenarioId: ScenarioId;
  nodes: Record<NodeId, BatteryNodeState>;
  extraNodes: BatteryNodeState[];
  tracks: FusedTrack[];
  tewaByTrack: Record<number, TrackTewaAssessment>;
  forecast: BatteryCounterfactualForecast;
  conformal: ConformalStatusSnapshot;
  mctsPlan: MctsPlanSnapshot;
  shadowWhatIf: ShadowWhatIfSnapshot | null;
  topParticleNeff: number;
  rlStats: RlPolicyStats;
  rlRecByTrack: Record<
    number,
    { action: EffectorAction; ucbScore: number; roeBlocked: EffectorAction[] }
  >;
  logs: EngagementLogEntry[];
  bda: BdaMetrics;
  activeLaserTargetIdx: number;
  activeJammerTargetIdx: number;
  civilAircraft: CivilAircraft[];
  envFeed: EnvironmentFeed | null;
  waveSummary: WaveAfterActionSummary | null;
  timelineEvents: TimelineTickEvent[];
}

export interface AiIntelligenceSlice {
  triageByTrack: Record<number, TriageDecision>;
  assessByTrack: Record<number, AssessApiResponse>;
  doctrineByTrack: Record<number, ClassifyResponse>;
  assessLoading: boolean;
  whatIfQuery: string;
  whatIfMeta: ScenarioEditPlan | null;
  whatIfLoading: boolean;
  briefExpandedByTrack: Record<number, boolean>;
  highlightedCitation: string | null;
}

export interface TacticalArenaSnapshotV51 {
  simTimeSec: number;
  nodes: Record<NodeId, BatteryNodeState>;
  extraNodes: BatteryNodeState[];
  tracks: FusedTrack[];
  tewaByTrack: Record<number, TrackTewaAssessment>;
  forecast: BatteryCounterfactualForecast;
  particles: ParticleCloudSnapshot[];
  conformal: ConformalStatusSnapshot;
  mctsPlan: MctsPlanSnapshot;
  shadowWhatIf: ShadowWhatIfSnapshot | null;
  interceptors: InterceptorSnapshot[];
  truthBda: TruthTargetSnapshot[];
  visualEffects: VisualBurstEffect[];
  activeLaserTargetIdx: number;
  activeJammerTargetIdx: number;
  timelineMode: TimelineMode;
  timelineOffsetSec: number;
  trailsByTrack: Record<number, TrackTrailPoint[]>;
  highlightedSensorNodeId: NodeId | null;
}

export type RedTeamConfirmationAction =
  | { kind: "SCENARIO"; scenarioId: ScenarioId }
  | { kind: "SABOTAGE_NODE"; nodeId: NodeId }
  | { kind: "SPAWN_FLANKER"; worldPos: Vec3 };

export type {
  AssessApiResponse,
  BatteryCounterfactualForecast,
  BatteryNodeState,
  BdaMetrics,
  CivilAircraft,
  CivilianHouseAabb,
  ClassifyResponse,
  ConformalStatusSnapshot,
  EffectorAction,
  EngagementLogEntry,
  EnvironmentFeed,
  FusedTrack,
  InterceptorSnapshot,
  MctsPlanSnapshot,
  NodeId,
  NodeStatus,
  ParticleCloudSnapshot,
  RlPolicyStats,
  ScenarioId,
  ShadowWhatIfSnapshot,
  ThreatClass,
  TimeOfDay,
  TrackTewaAssessment,
  TriageDecision,
  TruthTargetSnapshot,
  Vec3,
  VisualBurstEffect,
  WaveAfterActionSummary,
  WhatIfPerturbation,
  ScenarioEditPlan,
};
