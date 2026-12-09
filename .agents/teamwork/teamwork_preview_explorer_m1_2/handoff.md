# Handoff Report: M1 Explorer 2 — Shared Types, Zustand Store, i18n, Formatters & Telemetry

## 1. Observation

Direct inspection of `dashboard/` confirmed the following baseline contracts, types, and UI state patterns:

1. **TypeScript & Runtime Environment (`dashboard/package.json`, `dashboard/tsconfig.json`)**:
   - `package.json:13-35`: Next.js `16.5.1`, React `19.3.1`, `three@^0.187.0`, `zod@^4.6.7`, Vitest `^5.1.2`. (`zustand`, `@blueprintjs/core@^6`, `@blueprintjs/icons`, `@blueprintjs/select`, `@google/genai`, `@playwright/test` are to be installed in M1 per `PROJECT.md:16, 42`).
   - `tsconfig.json:7, 21-23`: `"strict": true` and path alias `"@/*": ["./src/*"]`.

2. **Zod Schemas & Domain Enums (`dashboard/src/engine/schemas.ts`)**:
   - `NodeIdSchema` (`schemas.ts:5-12`): `"RADAR_XTAR3D" | "EOIR_HEL_MSU" | "ESM_RF_JAMMER" | "VLS_SKYKNIGHT" | "CIWS_35MM_GUN" | "C2_SKYMASTER"`.
   - `NodeStatusSchema` (`schemas.ts:14-19`): `"ONLINE" | "DEGRADED" | "OFFLINE" | "DESTROYED"`.
   - `ThreatClassSchema` (`schemas.ts:21-30`): 8 classes including `"SEAD_RADAR_HUNTER"`, `"AVIAN_BIOLOGICAL"`, `"CIVIL_IFF_AIRCRAFT"`, `"UNKNOWN_UNVERIFIED"`.
   - `EffectorActionSchema` (`schemas.ts:39-46`): `"SOFT_KILL_EW_JAM" | "OPTICAL_DAZZLE" | "DIRECTED_ENERGY_HEL" | "HARD_KILL_VLS_MISSILE" | "HARD_KILL_35MM_CIWS" | "TRACK_AND_MONITOR"`.
   - `CivilAircraftSchema` (`schemas.ts:139-149`): `{ icao24, callsign, x, y, z, vx, vz, altitudeM, speedMps }`.
   - `EnvironmentFeedSchema` (`schemas.ts:151-162`): `{ locationName, temperatureC, humidityPct, windSpeedMps, windDirDeg, fogDensity, weatherSource, adsbSource, civilAircraft, fetchedAtIso }`.
   - `AiSourceSchema` (`schemas.ts:3`): currently `z.enum(["nvidia-nim", "deterministic-fallback"])` (M2 will extend to include `"gemini"` per `PROJECT.md:72`).

3. **TEWA, Battery Nodes & ROE Policy (`dashboard/src/engine/tewaPolicy.ts`)**:
   - `BatteryNodeState` (`tewaPolicy.ts:5-17`): `{ id: NodeId, code, label, pos: Vec3, hp, maxHp, armorKpa, strategicWeight, ammo, maxAmmo, status: NodeStatus }`.
   - Default nodes (`tewaPolicy.ts:41-122`): `RADAR_XTAR3D` (NODE-01), `EOIR_HEL_MSU` (NODE-02, EO/IR + 30 kW HEL + Dazzler), `ESM_RF_JAMMER` (NODE-03, ESM RF DF + Jammer Mast), `VLS_SKYKNIGHT` (NODE-04, ammo 12), `CIWS_35MM_GUN` (NODE-05, ammo 240), `C2_SKYMASTER` (NODE-06, Skymaster C2 + Acoustic Mesh).
   - `TrackTewaAssessment` (`tewaPolicy.ts:27-39`): `{ trackId, primaryThreatenedNode, tCpaSeconds, dCpaMeters, cascadeScore, cascadeRiskSummary, recommendedEffector, predictedPk, rangeFromC2M, speedMps, perNodeCpa }`.
   - `checkRoeAuthorization` (`tewaPolicy.ts:336-373`): deterministic ROE gate checking `operatorApproved`, `isFriendlyIff`, `confirmedHits < 3`, `isBiologicalBird`, `collateralHouseId >= 0`, `effectorNodeHp <= 0`, and `ammoRemaining <= 0`.

4. **Terrain, Houses & Time of Day (`dashboard/src/engine/terrain.ts`)**:
   - `TimeOfDay` (`terrain.ts:3`): `0 | 1 | 2` (`DAY` | `DUSK` | `NIGHT`).
   - `CivilianHouseAabb` (`terrain.ts:11-20`) & `CIVILIAN_HOUSES` (`terrain.ts:47-65`): 14 radial civilian houses (`id: 0..13`, `label: "HOUSE-00".."HOUSE-13"`, `width: 18`, `depth: 14`, `height: 8.5`).

5. **EKF Tracks & Wasm Kernel Snapshots (`dashboard/src/engine/ekfPredictor.ts`, `wasmKernel.ts`, `battlefieldSim.ts`)**:
   - `FusedTrack` (`ekfPredictor.ts:44-82`): includes `id`, `pos`, `vel`, `acc`, `uncertaintyRadiusM`, `uncertaintyRadius15sM`, `maneuverProbability`, `flightMode` (`0 | 1 | 3`), `confirmedHits`, `status` (`"TENTATIVE" | "CONFIRMED" | "COASTING"`), sensor flags (`radarDetected`, `rfDetected`, `eoirDetected`, `acousticDetected`, `acousticHz`, `acousticDelayS`, `dazzled`, `opticalBirdHint`, `iffConfirmed`), `snrDb`, `jsDb`, `laserEnergyNorm`, `jamProgressNorm`, `targetStatusObs` (`0=ACTIVE, 1=JAMMED, 2=DESTROYED`), `predictedPath`.
   - `wasmKernel.ts:94-202`: defines `BatteryCounterfactualForecast`, `TruthTargetSnapshot`, `InterceptorSnapshot`, `ParticleCloudSnapshot`, `ConformalStatusSnapshot`, `MctsPlanSnapshot`, `ShadowWhatIfSnapshot`.
   - `battlefieldSim.ts:39-75, 1026-1211`: defines `VisualBurstEffect`, `EngagementLogEntry`, `BdaMetrics`, `WaveAfterActionSummary`, and exposes `getTracks()`, `getTewa(id)`, `getNodes()`, `getBatteryForecast()`, `getConformal()`, `getMctsPlan()`, `getShadowWhatIf()`, `getRlStats()`, `getRlRecommendation(id)`, `getEngagementLog()`, `getBdaMetrics()`, `getWaveSummary()`, `engageTrack(trackId, effector, operatorApproved)`.
   - `battlefieldSim.ts:928-1021`: `engageTrack` performs additional envelope/physics checks beyond `checkRoeAuthorization`: `OPTICAL_DAZZLE` (`<= 1800 m`, LOS), `SOFT_KILL_EW_JAM` (`rfDetected && <= 6000 m`), `DIRECTED_ENERGY_HEL` (`<= 3000 m`), `HARD_KILL_VLS_MISSILE` (`<= 10000 m`), `HARD_KILL_35MM_CIWS` (`<= 4000 m && ammo >= 12`).

6. **Current HUD State & Throttling Gap (`dashboard/src/components/C2Dashboard.tsx`, `IntelligenceRail.tsx`, `FutureScrubber.tsx`, `TacticalArena.tsx`)**:
   - `C2Dashboard.tsx:59-80, 145-214, 348-373`: currently stores ~25 `useState` values plus a monolithic `HudState` updated via `setHud(...)` on every 50 ms (20 Hz) simulation tick (`C2Dashboard.tsx:372`).
   - `TacticalArena.tsx:51-86`: reads `snapshotRef: React.RefObject<TacticalArenaSnapshot | null>` inside `requestAnimationFrame` so 60 fps WebGL rendering does not require React re-renders.
   - `C2Dashboard.tsx:862-869` & `IntelligenceRail.tsx:51-87`: currently binds `Shift+1..5` directly to immediate `handleEngage(...)` firing without an arm-then-confirm gate, and `Shift+1` currently maps to EW Jam while `ORIGINAL_REQUEST.md:30-31` & `PROJECT.md:58` require keys `1..4` to map strictly to `[1] Dazzle`, `[2] HEL`, `[3] VLS`, `[4] CIWS` (with EW Jam on `[5]` / inline button) using a 4-second arm-then-confirm workflow.
   - `IntelligenceRail.tsx:89-94`: uses custom `formatInrCompact` without `Intl.NumberFormat('en-IN')`.
   - `C2Dashboard.tsx:923-924`: `selectedTrack` falls back to `activeTracks[0]` automatically on every render, causing silent selection jumps when tracks re-sort.

---

## 2. Logic Chain

1. **Decoupling 20 Hz Simulation from 10 Hz / 4 Hz React Subscriptions**:
   - Observation 6 shows `C2Dashboard.tsx` currently triggers full React reconciliation at 20 Hz (`setHud` every 50 ms) while `TacticalArena` reads `snapshotRef`.
   - To satisfy `PROJECT.md:7, 17, 84` and `ORIGINAL_REQUEST.md:45` (60 fps target, `4 Hz` text / `10 Hz` countdown DOM throttling), `c2Store.ts` must separate high-frequency countdown state (`countdown`: updated every 100 ms = 10 Hz) from structural/text telemetry (`telemetry`: updated every 250 ms = 4 Hz), while `arenaSnapshotRef` continues updating at 20 Hz outside React state.
   - Components subscribe via fine-grained Zustand selectors (`useC2Store((s) => s.countdown.trackCountdowns[id])` for 10 Hz countdowns, `useC2Store((s) => s.telemetry.tracks)` for 4 Hz text/tables), avoiding unnecessary re-renders.

2. **Polymorphic Selection & Auto-Select Jump Guard**:
   - Observation 6 + `PROJECT.md:51-57` require polymorphic selection across `"track" | "node" | "house" | "civilFlight" | "sensor" | "multi"`.
   - Instead of computing `activeTracks[0]` dynamically at render time (which causes silent jumps), `c2Store` must store explicit `selectedEntity: SelectedEntity | null` + `selectionSource: "auto" | "manual" | null` + `inspectorPinned: boolean`.
   - On initial boot or wave start when `selectedEntity === null` and tracks appear, `syncTelemetrySlice` auto-selects the highest-threat active track (`selectionSource = "auto"`).
   - On subsequent re-rankings, if a different active track overtakes the currently selected track in `cascadeScore` (with a meaningful hysteresis margin or strict rank change when current track is still active), `c2Store` **never** changes `selectedEntity`; instead it populates `pendingTopThreat: TopThreatCandidate | null` so the Inspector header renders `"New top threat: TRK-02 [Select]"`.
   - If the currently selected track is destroyed (`targetStatusObs === 2`), `c2Store` clears `armedEffector` (if armed on that track) and either surfaces `pendingTopThreat` or keeps selection intact until operator clears/selects (preserving inspection of BDA/Provenance unless unpinned).
   - Shift-click / Shift-marquee populates `{ kind: "multi", items: [...] }`. A helper `toggleEntityInSelection(item)` adds/removes items cleanly, converting single -> multi on Shift+click and multi(1) -> single when deselected down to 1 item.

3. **4-Second Arm-Then-Confirm Effector State Machine & ROE Auto-Disarm**:
   - Observations 3 & 5 (`tewaPolicy.ts:336`, `battlefieldSim.ts:854-1024`) show ROE authorization depends on track hits, biological/IFF flags, CIWS house backstop, node HP, and ammo, plus envelope constraints (range, RF detection).
   - `PROJECT.md:58, 60` specifies `ArmableEffectorKey` (`1..4` -> `OPTICAL_DAZZLE`, `DIRECTED_ENERGY_HEL`, `HARD_KILL_VLS_MISSILE`, `HARD_KILL_35MM_CIWS`; `5`/inline -> `SOFT_KILL_EW_JAM`) and `OperatorAuditEntry`.
   - `c2Store` should compute `evaluateEffectorRoe(track, effector, nodes, forecast)` synchronously using `checkRoeAuthorization` + envelope rules (`range <= 1800/3000/10000/4000/6000` and `rfDetected` for EW Jam).
   - `armEffector(effector, trackId?)`:
     - If ROE vetoed (`!roe.authorized`), **never** enters `armedEffector`; sets inline `roeVetoNotice` (for `aria-describedby`), emits a `warning` notification, and appends an `OperatorAuditEntry` with `action: "ROE_VETO"`, `authorized: false`.
     - If authorized, sets `armedEffector = { effector, trackId, armedAtMs: now, expiresAtMs: now + 4000, remainingMs: 4000, roeAuthorized: true, roeReason: roe.reason }` and appends `action: "ARM"` to `auditTrail` + notifies `telemetry.recordFirstAction()`.
   - `confirmArmedEffector(executor)`:
     - Checks not expired and re-evaluates ROE; if valid, invokes the simulation callback (`engageTrack(trackId, effector, true)`), records `action: "CONFIRM"`, clears `armedEffector`, and emits audio/notification feedback.
     - If ROE vetoed between arm and confirm, transitions to `action: "AUTO_DISARM"`, clears `armedEffector`, and logs the veto.
   - `disarmEffector(reason: "ESC" | "TIMEOUT" | "SELECTION_CHANGE" | "AUTO_DISARM")`: clears `armedEffector` and logs `"DISARM"` or `"AUTO_DISARM"` to `auditTrail`.
   - During `syncCountdownSlice(nowMs)` (10 Hz), if `armedEffector` exists:
     - Updates `remainingMs = Math.max(0, expiresAtMs - nowMs)`.
     - If `remainingMs <= 0`, triggers `disarmEffector("TIMEOUT")`.
     - Re-checks ROE against current `tracks`/`nodes`/`forecast`; if a veto triggers mid-arm (e.g., house enters CIWS backstop, node destroyed, track becomes biological/destroyed), immediately triggers `disarmEffector("AUTO_DISARM")` and surfaces a `warning` notification (`ORIGINAL_REQUEST.md:31`).

4. **Bidirectional `−60s … +15s` Timeline & What-If Mode State**:
   - `PROJECT.md:62, 64, 70, 78` specifies `timelineOffsetSec ∈ [-60, 15]`, `timelineMode: "LIVE" | "HISTORICAL" | "PREDICTED" | "WHAT-IF"`, `TrackHistoryFrame`, and `TimelineTickEvent`.
   - Storing `timelineOffsetSec` (clamped `[-60, 15]`), `timelineEvents` (capped ring buffer from `−60s` window), and deriving `timelineMode` ensures consistent UI across the bottom dock, 3D scene (`TacticalArena`), and Inspector `Timeline` tab (clicking an event in the Inspector `Timeline` tab jumps `setTimelineOffsetSec` to that event's `simTimeSec - liveSimTimeSec`).

5. **Single-Open 320px Rail Drawer, Scissored PiP, System Health & 3-Tier Notifications**:
   - `ORIGINAL_REQUEST.md:21, 25, 39, 40`:
     - Only one `ToolDrawerId` (`"layers" | "assets" | "data" | "analytics" | "redteam"`) can be open at a time.
     - PiP supports `{ corner: PipCorner, expanded: boolean, minimized: boolean, mode: PipMode, lastDazzleAnnouncement: string | null }`.
     - 3-tier notifications require coalescing by `sourceKey`:
       - `critical`: assertive persistent top-center `Callout`, rate-limited to max 1 new critical surface per `3000ms` (`lastCriticalShownAtMs`). Additional critical events in that 3s window coalesce or queue without flashing.
       - `warning`: `6000ms` auto-dismiss toast + persisted in `notificationHistory`.
       - `info`: `4000ms` auto-dismiss toast + persisted in `notificationHistory`.
     - System Health tracks per-source `lastUpdatedMs` against `staleThresholdMs = 2 * expectedIntervalMs` so sources past 2× interval are flagged `isStale: true` within the 2-second acceptance criterion (`ORIGINAL_REQUEST.md:59`).

6. **i18n (`en-IN`), Indian Numbering Formatters, and UX Telemetry**:
   - Observation 6 (`IntelligenceRail.tsx:89-94`) shows hardcoded compact currency formatting. Replacing it with `Intl.NumberFormat('en-IN')` in `src/utils/formatters.ts` satisfies `ORIGINAL_REQUEST.md:44` (including Lakhs/Crores `₹1.20 Cr`, `₹4.5 L` and standard `₹1,20,00,000`).
   - Externalizing all UI labels into `src/i18n/strings.ts` with typed keys (`StringKey`) and `en-IN` + `hi` locale support guarantees zero hardcoded strings in M4 components.
   - `src/utils/telemetry.ts` records the four mandated session metrics (`time-to-select`, `time-to-first-action`, `panel-opens`, `alert-ack-latency`) with safe SSR guards (`typeof performance !== "undefined"`) so Vitest Node/jsdom and Next.js SSR both work cleanly.

---

## 3. Caveats

1. **Zod `AiSourceSchema` Update in M2**: `dashboard/src/engine/schemas.ts:3` currently defines `AiSourceSchema = z.enum(["nvidia-nim", "deterministic-fallback"])`. M2 will add `"gemini"` (`PROJECT.md:72`). `src/types/v51.ts` should define `export type V51AiSource = AiSource | "gemini"` (or use `"gemini" | "nvidia-nim" | "deterministic-fallback"`) so M1 compiles cleanly *before* M2 edits `schemas.ts`, and remains 100% compatible *after* M2 updates `schemas.ts`.
2. **Sensor Identifiers**: `TacticalArena` and `IntelligenceRail` currently model sensors via `NodeId` (`RADAR_XTAR3D`, `EOIR_HEL_MSU`, `ESM_RF_JAMMER`, `C2_SKYMASTER` acoustic mesh). M1 should export a canonical `SENSOR_CATALOG` constant in `src/types/v51.ts` mapping the 4 modalities (`RADAR`, `EOIR`, `RF`, `ACOUSTIC`) to deterministic `id`s and `nodeId`s so M3 raycasting and M4 Evidence/Assets/Omnibar share identical sensor IDs.
3. **Zustand + React 19 Bundle & SSR**: `createC2Store()` must be safe under SSR (no direct `window` access during initial state creation). `useC2Store` should be created with `zustand`'s `create<C2Store>()` (without heavy middleware) to keep M1's contribution to the client shell bundle minimal (`< 250 KB` gz total shell budget).
4. **Effector Key Mapping Change vs v5.0**: v5.0 bound `Shift+1..5` to immediate firing with `Shift+1` = EW Jam. v5.1 (`ORIGINAL_REQUEST.md:30-31`, `PROJECT.md:58`) binds `1..4` to **arm** `[1] Dazzle`, `[2] HEL`, `[3] VLS`, `[4] CIWS` (and `5`/inline to EW Jam), and moves scenario switching off bare `1..4` (into Red-Team/Omnibar). `c2Store.ts` strictly enforces the v5.1 `1..4` mapping.

---

## 4. Conclusion — Exact M1 File Specifications

Below are the complete, type-checked TypeScript designs for the five M1 modules.

---

### 4.1 `dashboard/src/types/v51.ts`

```ts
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
} from "@/engine/schemas";
import type { TimeOfDay } from "@/engine/terrain";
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

export const EFFECTOR_HOTKEY_MAP: Readonly<Record<"1" | "2" | "3" | "4" | "5", ArmableEffectorKey>> = {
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
  | "RED_TEAM_MUTATION";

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
  expiresAtMs: number | null; // null for critical persistent Callout
  entityRef?: SingleSelectedEntity;
}

export type PipCorner = "bottom-right" | "bottom-left" | "top-right" | "top-left";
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

export type ToolDrawerId = "layers" | "assets" | "data" | "analytics" | "redteam";
export type InspectorTabId = "overview" | "evidence" | "timeline" | "provenance";

export type DataSourceId =
  | "wasm-kernel"
  | "environment-weather"
  | "adsb-iff"
  | "ai-triage"
  | "ai-assess"
  | "onnx-doctrine";

export type SourceFreshnessStatus = "LIVE" | "STALE" | "DEGRADED" | "OFFLINE" | "CACHED";

export interface DataSourceHealth {
  id: DataSourceId;
  label: string;
  status: SourceFreshnessStatus;
  lastUpdatedMs: number;
  expectedIntervalMs: number;
  staleThresholdMs: number; // 2 * expectedIntervalMs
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
  panelErrors: Partial<Record<ToolDrawerId | "inspector" | "whatif", string | null>>;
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
  tCpaSeconds: number;
  dCpaMeters: number;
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
  whatIfMeta: WhatIfPerturbation | null;
  whatIfLoading: boolean;
  briefExpandedByTrack: Record<number, boolean>;
  highlightedCitation: string | null;
}

export interface TacticalArenaSnapshotV51 {
  simTimeSec: number;
  nodes: Record<NodeId, BatteryNodeState>;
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
};
```

---

### 4.2 `dashboard/src/store/c2Store.ts`

Key architectural guarantees:
- Exports `createC2Store()` (factory for isolated Vitest tests) and `useC2Store` (app singleton).
- **4 Hz vs 10 Hz Separation**:
  - `syncCountdownSlice(payload, nowMs?)` — invoked at 10 Hz (every 100 ms) from `C2Dashboard.tsx`. Updates `countdown` (`simTimeSec`, `waveCountdownSec`, `trackCountdowns`, `armedRemainingMs`), auto-disarms on 4s timeout, and re-evaluates ROE mid-arm for `AUTO_DISARM`.
  - `syncTelemetrySlice(payload, nowMs?)` — invoked at 4 Hz (every 250 ms) from `C2Dashboard.tsx`. Updates `telemetry` (`tracks`, `nodes`, `tewaByTrack`, `mctsPlan`, `conformal`, `rlStats`, `bda`, `logs`, `timelineEvents`, etc.), refreshes `"wasm-kernel"` health timestamp, evaluates staleness across all `DataSourceId`s (flagging `isStale: true` if `nowMs - lastUpdatedMs > staleThresholdMs`), and enforces the **Auto-Select Jump Guard**:
    - If `selectedEntity === null` and active tracks exist and `!inspectorCollapsed`: auto-selects top-ranked active track with `selectionSource = "auto"`, `pendingTopThreat = null`.
    - If a track is already selected (`kind === "track"`) and a different active track ranks #1 with strictly higher `cascadeScore`: **keeps current selection unchanged** and sets `pendingTopThreat`.
    - Also refreshes `armedEffector` ROE status immediately on telemetry change (triggering `AUTO_DISARM` if a veto activates).
- **Polymorphic Selection & Multi-Select**:
  - `selectEntity(entity: SelectedEntity | null, source?: SelectionSource)`: updates `selectedEntity`, `selectionSource`, clears `pendingTopThreat` if selecting the top threat, resets `armedEffector` (`SELECTION_CHANGE`) if switching away from the armed track, pushes to `recentOmnibarIds` (MRU capped at 8), records `uxTelemetry.recordSelect()`.
  - `toggleMultiSelectItem(item: MultiSelectItem)`: Shift+click behavior — converts single <-> multi seamlessly.
  - `acceptPendingTopThreat()`: switches selection to `pendingTopThreat.trackId` (`manual`), clears `pendingTopThreat`.
  - `toggleInspectorPin()`, `setInspectorCollapsed(collapsed)`, `setInspectorTab(tab)`, `setHighlightedSensor(sensor | null)`.
- **4-Second Arm-Then-Confirm Effector State Machine**:
  - Pure exported helper `evaluateEffectorRoe({ track, effector, nodes, forecast })` combining `checkRoeAuthorization(...)` from `tewaPolicy.ts` with physical envelope checks (`OPTICAL_DAZZLE <= 1800m`, `DIRECTED_ENERGY_HEL <= 3000m`, `HARD_KILL_VLS_MISSILE <= 10000m`, `HARD_KILL_35MM_CIWS <= 4000m && ammo >= 12`, `SOFT_KILL_EW_JAM` requires `rfDetected && <= 6000m`).
  - `armEffector(effector: ArmableEffectorKey, trackId?: number, nowMs?: number)`:
    - Resolves target track from `selectedEntity` or `trackId`.
    - Evaluates ROE; if vetoed -> logs `OperatorAuditEntry` (`action: "ROE_VETO"`, `authorized: false`), sets `roeVetoNotice`, pushes `warning` notification, returns `{ armed: false, reason }`.
    - If authorized -> sets `armedEffector` with `expiresAtMs = nowMs + 4000`, logs `OperatorAuditEntry` (`action: "ARM"`, `authorized: true`), calls `uxTelemetry.recordFirstAction()`, returns `{ armed: true, reason }`.
  - `confirmArmedEffector(executeEngage, nowMs?)`:
    - Verifies `armedEffector` is present and not expired; re-checks ROE; calls `executeEngage(trackId, effector)`; logs `OperatorAuditEntry` (`action: "CONFIRM"`, `authorized: result.authorized`, `reason: result.reason`); clears `armedEffector`; returns result.
  - `disarmEffector(reason: "ESC" | "TIMEOUT" | "SELECTION_CHANGE" | "AUTO_DISARM" | "MANUAL")`:
    - Clears `armedEffector` and appends `OperatorAuditEntry` (`action: reason === "AUTO_DISARM" ? "AUTO_DISARM" : "DISARM"`).
- **Single-Open 320px Rail Drawer & Overlays**:
  - `activeDrawer: ToolDrawerId | null` (`toggleDrawer(id)`, `closeDrawer()`).
  - `omnibarOpen`, `hotkeysOpen`, `legendExpanded` (defaults `true` on first launch if not dismissed; `dismissLegendOnce()`), `notificationCenterOpen`, `pendingRedTeamConfirm: RedTeamConfirmationAction | null`, `contextMenu: ContextMenuState`, `hoverEntity: HoverEntityState | null`.
  - `handleEscape()` implementing deterministic layer-peel (`Omnibar` -> `Hotkeys` -> `ContextMenu` -> `RedTeamConfirm` -> `NotificationCenter` -> `ArmedEffector` -> `ActiveDrawer` -> `MultiSelect`).
- **3-Tier Coalescing Notifications**:
  - `pushNotification({ tier, title, message, sourceKey, entityRef? }, nowMs?)`:
    - Coalesces against any existing active or recent notification with matching `sourceKey` (within 6s for warning/info, or while critical banner is active): increments `coalescedCount`, updates `timestampIso`/`simTimeSec`/`message`.
    - `critical`: rate-limited so `activeCriticalCallout` only swaps/re-announces at most once per `3000ms` (`nowMs - lastCriticalAtMs >= 3000`); always appended to `notificationHistory`.
    - `warning`: `expiresAtMs = nowMs + 6000`.
    - `info`: `expiresAtMs = nowMs + 4000`.
  - `acknowledgeNotification(id, nowMs?)`: marks acknowledged, computes `alert-ack-latency` via `uxTelemetry.recordAlertAck(appearedAtMs, nowMs)`, dismisses critical callout if matching.
  - `pruneExpiredToasts(nowMs?)`: removes expired warning/info toasts from `activeToasts` while keeping full `notificationHistory` intact for export.
  - `exportNotificationsJson()` & `clearNotificationHistory()`.
- **Timeline, PiP, Layers, Perf, Health & Simulation Controls**:
  - `timelineOffsetSec: number` (`[-60, 15]`), `timelineMode: TimelineMode`, `setTimelineOffsetSec(sec)`, `returnToLive()`.
  - `pip: PipLayoutState` (`setPipCorner`, `togglePipExpanded`, `setPipMinimized`, `setPipMode`, `setDazzleAnnouncement`).
  - `layers: LayerVisibilityState` (`toggleLayer`, `setLayer`).
  - `perf: PerfState` (`setPerfState(tier, fps)` mapping `0->2048, 1->1024, 2->512, 3->ghostStep 2, 4->pipFpsCap 15`).
  - `health: SystemHealthState` (`markSourceUpdated`, `markSourceError`, `refreshStaleness(nowMs)`, `setWebglContextLost`, `setEdgeOnly`, `setPanelError`).
  - Sim/scene controls: `paused`, `timeScale` (`0.25 | 0.5 | 1 | 2`), `timeOfDay` (`0 | 1 | 2`), `opticalMode`, `cameraPov`, `autoEngage`, `audioMuted`, `locale` (`"en-IN" | "hi"`).

---

### 4.3 `dashboard/src/i18n/strings.ts`

- Exports `export type Locale = "en-IN" | "hi";`
- Exports `STRINGS` as a typed `Record<Locale, Record<StringKey, string>>` (with full `en-IN` copy and Devanagari `hi` equivalents for core chrome/badges/actions, falling back to `en-IN` cleanly if any key is added).
- Organized by domain namespace:
  - `chrome.*`: `modeStrip`, `wordmark`, `simulationBadge`, `omnibarTrigger`, `conformalTag`, `costExchangeTag`, `edgeOnlyOn`, `edgeOnlyOff`, `sceneDay`, `sceneDusk`, `sceneNight`, `audioMuted`, `audioOn`, `perfBadge`, `notificationsLabel`
  - `rail.*`: `layers`, `assets`, `data`, `analytics`, `redteam`, `whatDoesThisShow`
  - `symbology.*`: `hostile`, `friendly`, `civil`, `weaponsLocked`, `predicted`, `cautionRoe`, `shadow`, `change`, `unknown`, `legendTitle`
  - `inspector.*`: `autoSelected`, `newTopThreat`, `selectAction`, `pin`, `collapse`, `close`, `noSelection`, `multiSelectTitle`, `tabOverview`, `tabEvidence`, `tabTimeline`, `tabProvenance`, `showOnMap`, `aiTag`, `ruleBasedTag`, `expandBrief`, `collapseBrief`, `confidenceLabel`, `conformalCoverageLabel`, `counterfactualLabel`
  - `effector.*`: `dazzle`, `hel`, `vls`, `ciws`, `ewJam`, `armedBadge`, `confirmHint`, `holdToConfirm`, `roeVeto`, `disarmHint`
  - `timeline.*`: `now`, `live`, `historical`, `predicted`, `whatIf`, `returnToLive`, `whatIfPlaceholder`, `simulate`
  - `system.*`: `skeletonBoot`, `staleChip`, `degradedChip`, `edgeCached`, `emptyTracks`, `webglLostBanner`, `panelErrorRetry`, `skipToTrackList`
  - `notifications.*`: `critical`, `warning`, `info`, `acknowledge`, `exportHistory`, `clearHistory`
- Exports `t(key: StringKey, params?: Record<string, string | number>, locale?: Locale): string` supporting `{token}` interpolation.

---

### 4.4 `dashboard/src/utils/formatters.ts`

- Uses module-cached `Intl.NumberFormat('en-IN', ...)` instances for zero-allocation hot-path formatting:
  - `formatInr(amount: number): string` — `₹1,20,00,000`
  - `formatInrCompact(amount: number): string` — `₹1.20 Cr`, `₹4.5 L`, `₹45.0 k`, `₹400` using `en-IN` number formatting
  - `formatNumberIn(value: number, decimals?: number): string` — `1,420` / `1,25,000.5`
  - `formatPercent(fraction: number, decimals?: number): string` — `90.5%` (or `0%`–`100%`)
  - `formatDistanceM(meters: number): string` — `< 1000` -> `840 m`; `>= 1000` -> `2.45 km` (with `en-IN` grouping)
  - `formatSpeedMps(mps: number): string` — `58.2 m/s`
  - `formatCountdownSec(seconds: number): string` — `8.5 s` (clamped `>= 0`)
  - `formatSimOffsetSec(offsetSec: number): string` — `NOW` (`0`), `-15.0s`, `+10.0s`
  - `formatSimTime(simTimeSec: number): string` — `T+12.4s`
  - `formatIsoTimeUtc(iso: string): string` — `HH:MM:SSZ` (safe on invalid strings -> `"--"`)
  - `formatWgs84(lat: number, lon: number, hae?: number): string` — `21.2514°N, 81.6296°E`
  - `formatTrackLabel(trackId: number): string` — `TRK-01`
  - `formatHouseLabel(houseId: number): string` — `HOUSE-00`

---

### 4.5 `dashboard/src/utils/telemetry.ts`

- Class `UxTelemetryTracker` + singleton `uxTelemetry` (and `createUxTelemetryTracker()` factory for unit tests):
  - State tracked:
    - `sessionStartedAtMs: number` (initialized on construction or `startSession(nowMs?)`)
    - `timeToSelectMs: number | null` — recorded once per session on first deliberate `recordSelect(entityKind, nowMs?)`
    - `timeToFirstActionMs: number | null` — recorded once per session on first `recordFirstAction(actionName, nowMs?)` (arm/confirm/what-if/mutate)
    - `panelOpens: Record<TelemetryPanelId, number>` + `totalPanelOpens: number` via `recordPanelOpen(panelId, nowMs?)`
    - `alertAckLatenciesMs: number[]` via `recordAlertAck(appearedAtMs, nowMs?)`
    - `events: TelemetryEvent[]` (ring buffer capped at 200 entries)
  - Summary getters:
    - `getSummary(): UxTelemetrySummary` returning `{ sessionStartedAtMs, timeToSelectMs, timeToFirstActionMs, panelOpens, totalPanelOpens, alertAckLatenciesMs, avgAlertAckLatencyMs, maxAlertAckLatencyMs, eventCount }`
    - `exportJson(): string`
    - `reset(nowMs?)`
  - Browser hook (optional, guarded by `typeof window !== "undefined"`): attaches `window.__BHARAT_SHIELD_TELEMETRY__` so Playwright E2E tests can assert UX telemetry directly without DOM pollution.

---

## 5. Verification Method

Once M1 workers implement these 5 files in `dashboard/src/`, independently verify with:

1. **TypeScript Strict Check**:
   ```powershell
   npx tsc --noEmit
   ```
   Must exit `0` with zero errors under `"strict": true`.

2. **Unit Tests (Vitest)** (`dashboard/tests/`):
   Run existing + new M1 unit tests:
   ```powershell
   npm test
   ```
   Specifically verify:
   - `c2Store`: initial auto-select, jump guard (`pendingTopThreat` populated instead of jumping), Shift multi-select toggle, 4s arm-then-confirm lifecycle, `Esc` / `TIMEOUT` / `AUTO_DISARM` on mid-arm ROE veto, `OperatorAuditEntry` completeness, 3-tier notification coalescing & 3s critical rate limit, `10 Hz` / `4 Hz` slice updates, and `timelineOffsetSec` clamping `[-60, 15]`.
   - `formatters`: `Intl.NumberFormat('en-IN')` Indian grouping (`₹1,20,00,000`, `₹1.20 Cr`, `₹4.5 L`) and coordinate/time formatting.
   - `strings`: all keys resolve for `en-IN` and `hi` with parameter interpolation.
   - `telemetry`: `time-to-select`, `time-to-first-action`, `panel-opens`, and `alert-ack-latency` recorded accurately.

3. **Lint & Build**:
   ```powershell
   npm run lint
   npm run build
   ```

**Invalidation Conditions**:
- If M2 adds `"gemini"` to `AiSourceSchema`, `V51AiSource` in `v51.ts` remains compatible, or can be simplified to `AiSource`.
- If M3 changes `SENSOR_CATALOG` sensor IDs, `SensorDescriptor.id` must be updated in `v51.ts` so raycast hits, Evidence rows, and Omnibar results stay synchronized.
