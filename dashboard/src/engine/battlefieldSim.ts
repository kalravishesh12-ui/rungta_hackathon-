import type { FusedTrack, Vec3 } from "./ekfPredictor";
import { SimulationHistoryBuffer } from "./historyBuffer";
import type {
  CivilAircraft,
  DroneRfPolarRow,
  EffectorAction,
  NodeId,
  SensorCsvRow,
  ScenarioEditPlan,
  WhatIfPerturbation,
} from "./schemas";
import { TACTICAL_SCENARIOS, type ScenarioId } from "./scenarios";
import { LinUcbBanditPolicy, type LinUcbContextInput, type RlPolicyStats } from "./rlPolicy";
import { getTerrainHeight, type TimeOfDay } from "./terrain";
import {
  checkRoeAuthorization,
  computeDatalinkLatencyMs,
  computeLeadInterceptPoint,
  createDefaultBatteryNodes,
  distance3D,
  evaluateTrackThreatAcrossNodes,
  type BatteryNodeState,
  type TrackTewaAssessment,
} from "./tewaPolicy";
import type {
  OperatorAuditEntry,
  SensorModality,
  SingleSelectedEntity,
  TimelineTickEvent,
  TrackHistoryFrame,
  TrackTrailPoint,
} from "@/types/v51";
import {
  MAX_INTERCEPTORS,
  MAX_NODE_INSTANCES,
  MAX_TARGETS,
  NODE_INDEX_TO_ID,
  type BatteryCounterfactualForecast,
  type ConformalStatusSnapshot,
  type InterceptorSnapshot,
  type KernelEvent,
  type MctsPlanSnapshot,
  type ParticleCloudSnapshot,
  type PilotFlightInput,
  type PredictiveTrackSnapshot,
  type RawTargetObservation,
  type ShadowWhatIfSnapshot,
  type ShieldKernelBridge,
  type TruthTargetSnapshot,
} from "./wasmKernel";

export interface VisualBurstEffect {
  id: number;
  kind: "CIWS_AIRBURST" | "WARHEAD_BLAST" | "VLS_INTERCEPT";
  origin: Vec3;
  target: Vec3;
  ageSec: number;
  maxAgeSec: number;
  hit: boolean;
}

export interface EngagementLogEntry {
  id: number;
  timeSec: number;
  level: "INFO" | "WARN" | "ALERT" | "AUTH";
  message: string;
}

export interface BdaMetrics {
  ekfRmseM: number;
  avgMissDistanceM: number | null;
  threatsNeutralized: number;
  totalHostiles: number;
  nodesDestroyed: number;
  datalinkLatencyMs: number;
}

export interface TrackSensorEvidenceRow {
  sensorId: string;
  nodeId: NodeId;
  code: "RAD" | "ACO" | "RF-0" | "EO";
  modality: SensorModality;
  detected: boolean;
  lastUpdateSec: number;
  confidence: number;
  contributionWeight: number;
  detail: string;
  degraded: boolean;
}

export interface WaveAfterActionSummary {
  waveNumber: number;
  scenarioTitle: string;
  threatsNeutralized: number;
  totalHostiles: number;
  avgMissDistanceM: number | null;
  ekfRmseM: number;
  nodesSurviving: number;
  vlsExpended: number;
  ciwsExpended: number;
}

interface TrackSensorMeta {
  confirmedHits: number;
  snrDb: number;
  rfDetected: boolean;
  eoirDetected: boolean;
  radarDetected: boolean;
  acousticDetected: boolean;
  acousticHz: number;
  acousticDelayS: number;
  dazzled: boolean;
  opticalBirdHint: boolean;
  iffConfirmed: boolean;
  jsDb: number;
  laserEnergyNorm: number;
  jamProgressNorm: number;
  targetStatusObs: number;
  coasting: boolean;
}

interface DelayedSnapshotPacket {
  deliverAtSec: number;
  tracks: FusedTrack[];
  forecast: BatteryCounterfactualForecast;
}

interface ScenarioEditUndoState {
  targets: TruthTargetSnapshot[];
  extraNodes: BatteryNodeState[];
  fogDensity: number;
  windVx: number;
  windVz: number;
}

function buildSplineFromPrediction(p: PredictiveTrackSnapshot): Vec3[] {
  const pts: Vec3[] = [];
  for (let sec = 1; sec <= 15; sec++) {
    let pt: Vec3;
    if (sec <= 5) {
      const t = sec / 5;
      pt = {
        x: p.estPos.x + (p.predictedPath5s.x - p.estPos.x) * t,
        y: p.estPos.y + (p.predictedPath5s.y - p.estPos.y) * t,
        z: p.estPos.z + (p.predictedPath5s.z - p.estPos.z) * t,
      };
    } else if (sec <= 10) {
      const t = (sec - 5) / 5;
      pt = {
        x: p.predictedPath5s.x + (p.predictedPath10s.x - p.predictedPath5s.x) * t,
        y: p.predictedPath5s.y + (p.predictedPath10s.y - p.predictedPath5s.y) * t,
        z: p.predictedPath5s.z + (p.predictedPath10s.z - p.predictedPath5s.z) * t,
      };
    } else {
      const t = (sec - 10) / 5;
      pt = {
        x: p.predictedPath10s.x + (p.predictedPath15s.x - p.predictedPath10s.x) * t,
        y: p.predictedPath10s.y + (p.predictedPath15s.y - p.predictedPath10s.y) * t,
        z: p.predictedPath10s.z + (p.predictedPath15s.z - p.predictedPath10s.z) * t,
      };
    }
    const ground = getTerrainHeight(pt.x, pt.z) + 1.5;
    pts.push({ x: pt.x, y: Math.max(ground, pt.y), z: pt.z });
  }
  return pts;
}

export class BattlefieldSimulation {
  private kernel: ShieldKernelBridge;
  private scenarioId: ScenarioId = "SEAD_RAID";
  private waveNumber = 1;
  private simTimeSec = 0;
  private timeOfDay: TimeOfDay = 0;
  private fogDensity = 0.1;
  private selectedTrackIdx = 0;

  private nodes: Record<NodeId, BatteryNodeState> = createDefaultBatteryNodes();
  private fusedTracks = new Map<number, FusedTrack>();
  private sensorMeta = new Map<number, TrackSensorMeta>();
  private tewaMap = new Map<number, TrackTewaAssessment>();
  private batteryForecast: BatteryCounterfactualForecast = {
    unmitigatedCoverageLossPct: 0,
    earliestBreachSeconds: 99,
    predictedBreachNodeId: null,
    breachProbability: 0,
    terrainMaskEtaSeconds: 99,
    collateralHouseId: -1,
    recommendedEngageWindowS: [0, 15],
  };

  private interceptors: InterceptorSnapshot[] = [];
  private truthBda: TruthTargetSnapshot[] = [];
  private particles: ParticleCloudSnapshot[] = [];
  private conformal: ConformalStatusSnapshot = {
    targetCoverage: 0.9,
    liveEmpiricalCoverage: 0.905,
    globalAlphaT: 0.1,
    cusumAlertActive: false,
    perTrack: {},
  };
  private mctsPlan: MctsPlanSnapshot = {
    bestPlanSurvivalPct: 100,
    doNothingSurvivalPct: 100,
    survivalDeltaPct: 0,
    rolloutsExecuted: 1500,
    computeMs: 0,
    nodeThreatPressures: [0, 0, 0, 0, 0, 0],
    topBranches: [],
    perTrack: {},
  };
  private shadowWhatIf: ShadowWhatIfSnapshot | null = null;
  private stepTickCounter = 0;
  private humidityPct = 55;
  private rlPolicy = new LinUcbBanditPolicy();
  private lastActionByTrack = new Map<number, { action: EffectorAction; ctx: LinUcbContextInput }>();
  private extraCivilSlots: CivilAircraft[] = [];
  private visualEffects: VisualBurstEffect[] = [];
  private logs: EngagementLogEntry[] = [];
  private missDistances: number[] = [];
  private delayedQueue: DelayedSnapshotPacket[] = [];

  private activeLaserTargetIdx = -1;
  private activeJammerTargetIdx = -1;
  private pilotedTargetIdx: number | null = null;
  private nextIdCounter = 1;
  private prevDestroyedSet = new Set<NodeId>();
  private autoEngage = false;
  private lastAutoEngageSimSec = -99;
  private lastCiwsFireTimeByTrack = new Map<number, number>();
  private backstopWarnedTracks = new Set<number>();
  private historyBuffer = new SimulationHistoryBuffer();
  private auditTrail: OperatorAuditEntry[] = [];
  private lastScenarioEditUndo: ScenarioEditUndoState | null = null;
  private degradedSensors = new Set<NodeId>();
  private firstDetectedTracks = new Set<number>();
  private prevCusumByTrack = new Map<number, boolean>();
  private lastSensorUpdateByTrack = new Map<
    number,
    Record<"RAD" | "ACO" | "RF-0" | "EO", number>
  >();

  constructor(
    kernel: ShieldKernelBridge,
    options?: { autoEngage?: boolean }
  ) {
    this.kernel = kernel;
    this.autoEngage = Boolean(options?.autoEngage);
    this.loadScenario("SEAD_RAID", 1);
  }

  setAutoEngage(enabled: boolean): void {
    this.autoEngage = enabled;
  }

  isAutoEngageEnabled(): boolean {
    return this.autoEngage;
  }

  startPiloting(targetIdx: number): boolean {
    const target = this.truthBda.find((truth) => truth.idx === targetIdx);
    if (!target || target.status !== 0) return false;
    if (!this.kernel.startPiloting(targetIdx)) return false;
    this.pilotedTargetIdx = targetIdx;
    this.kernel.setPilotInput({ throttle: 0, turn: 0, climb: 0 });
    return true;
  }

  setPilotInput(input: PilotFlightInput): void {
    if (this.pilotedTargetIdx === null) return;
    this.kernel.setPilotInput(input);
  }

  stopPiloting(): void {
    this.kernel.stopPiloting();
    this.pilotedTargetIdx = null;
  }

  getPilotedTargetId(): number | null {
    return this.pilotedTargetIdx;
  }

  setEnvironment(timeOfDay: TimeOfDay, fogDensity = 0.1, humidityPct = this.humidityPct): void {
    this.timeOfDay = timeOfDay;
    this.fogDensity = fogDensity;
    this.humidityPct = humidityPct;
    this.kernel.setEnvironment(timeOfDay, fogDensity, humidityPct);
  }

  setWind(windVx: number, windVz: number): void {
    this.kernel.setWind(windVx, windVz);
  }

  runShadowWhatIf(perturbation: WhatIfPerturbation): ShadowWhatIfSnapshot {
    let disabledMask = 0;
    for (const nodeId of perturbation.disabledNodes) {
      const idx = NODE_INDEX_TO_ID.indexOf(nodeId);
      if (idx >= 0) disabledMask |= 1 << idx;
    }
    const snap = this.kernel.runShadowWhatIf({
      disabledNodeMask: disabledMask,
      fogOverride: perturbation.fogOverride ?? -1,
      windSpeedMps: perturbation.windSpeedOverrideMps ?? -1,
      ammoOverrideVls: perturbation.vlsAmmoOverride ?? -1,
      roeHouseWeight: perturbation.roeHouseWeight ?? 1.0,
    });
    this.shadowWhatIf = snap;
    return snap;
  }

  clearShadowWhatIf(): void {
    this.shadowWhatIf = null;
  }

  injectCivilIffTracks(aircraft: CivilAircraft[]): void {
    this.extraCivilSlots = aircraft.slice(0, 4);
    for (let i = 0; i < this.extraCivilSlots.length; i++) {
      const ac = this.extraCivilSlots[i];
      const slotIdx = 12 + i;
      this.kernel.spawnTruthTargetEx(
        slotIdx,
        ac.x,
        ac.y,
        ac.z,
        ac.vx,
        0,
        ac.vz,
        8.5,
        25.0,
        0,
        -1,
        2 // signatureClass = 2 (FRIENDLY_IFF civil aircraft)
      );
    }
    this.pushLog(
      "INFO",
      `ADSB/IFF: Injected ${this.extraCivilSlots.length} civil corridor flights (Mode-S protected).`
    );
  }

  ingestSensorUpload(rows: SensorCsvRow[], label = "UPLOADED_SENSOR_LOG"): void {
    this.loadScenario(this.scenarioId, 1);
    this.kernel.initKernel(7711);
    this.kernel.setEnvironment(this.timeOfDay, this.fogDensity, this.humidityPct);
    const capped = rows.slice(0, 12);
    for (let i = 0; i < capped.length; i++) {
      const r = capped[i];
      this.kernel.spawnTruthTargetEx(
        i,
        r.x,
        r.y,
        r.z,
        r.vx,
        r.vy,
        r.vz,
        r.rcsM2,
        r.rfWatts,
        r.warheadKg,
        r.iffConfirmed ? -1 : 0,
        r.iffConfirmed ? 2 : 0
      );
    }
    this.injectCivilIffTracks(this.extraCivilSlots);
    for (let i = 0; i < 4; i++) this.step(0.05);
    this.pushLog("INFO", `INGESTED ${capped.length} tracks from ${label}.`);
  }

  /**
   * Convert spherical DroneRF + Acoustic polar frames into terrain-clamped Cartesian
   * tracks targeting the FOB core while flagging passive bird returns safely.
   */
  ingestDroneRfPolarRows(
    rows: DroneRfPolarRow[],
    label = "dronerf_sample_raid.csv"
  ): void {
    const converted: SensorCsvRow[] = [];
    const birdIndices: number[] = [];

    for (let i = 0; i < Math.min(rows.length, 12); i++) {
      const row = rows[i];
      const cosEl = Math.cos(row.elRad);
      const x = row.rangeM * cosEl * Math.cos(row.azRad);
      const z = row.rangeM * cosEl * Math.sin(row.azRad);
      const groundY = getTerrainHeight(x, z);
      const y = Math.max(groundY + 35, row.rangeM * Math.sin(row.elRad));

      const isBird = row.acousticHz === 0 && row.rfPowerW === 0 && row.snrDb < 14;
      const horizNorm = Math.max(1, Math.hypot(x, z));
      const speed = isBird ? 14 : 42 + (row.acousticHz > 0 ? Math.min(24, row.acousticHz * 0.12) : 12);
      const vx = isBird ? -z / horizNorm * speed : (-x / horizNorm) * speed;
      const vz = isBird ? x / horizNorm * speed : (-z / horizNorm) * speed;
      const vy = isBird ? 0 : Math.max(-18, -((y - 25) / Math.max(8, row.rangeM / speed)));

      if (isBird) birdIndices.push(i);
      converted.push({
        x,
        y,
        z,
        vx,
        vy,
        vz,
        rcsM2: isBird ? 0.015 : 0.06 + row.rfPowerW * 0.012,
        rfWatts: row.rfPowerW,
        warheadKg: isBird ? 0 : 7.0,
        iffConfirmed: false,
      });
    }

    this.loadScenario(this.scenarioId, 1);
    this.kernel.initKernel(8821);
    this.kernel.setEnvironment(this.timeOfDay, this.fogDensity, this.humidityPct);
    for (let i = 0; i < converted.length; i++) {
      const r = converted[i];
      const isBird = birdIndices.includes(i);
      this.kernel.spawnTruthTargetEx(
        i,
        r.x,
        r.y,
        r.z,
        r.vx,
        r.vy,
        r.vz,
        r.rcsM2,
        r.rfWatts,
        r.warheadKg,
        isBird ? -1 : i % 6,
        isBird ? 1 : 0
      );
    }
    this.injectCivilIffTracks(this.extraCivilSlots);
    for (let i = 0; i < 4; i++) this.step(0.05);
    this.pushLog(
      "INFO",
      `DRONERF POLAR INGEST: ${converted.length} frames (${birdIndices.length} biological) from ${label}.`
    );
  }

  getEnvironment(): { timeOfDay: TimeOfDay; fogDensity: number } {
    return { timeOfDay: this.timeOfDay, fogDensity: this.fogDensity };
  }

  setSelectedTrack(trackId: number): void {
    this.selectedTrackIdx = trackId;
    this.kernel.setSelectedTrack(trackId);
  }

  loadScenario(scenarioId: ScenarioId, wave = 1): void {
    this.stopPiloting();
    const def = TACTICAL_SCENARIOS[scenarioId];
    this.scenarioId = scenarioId;
    this.waveNumber = wave;
    this.simTimeSec = 0;
    this.fusedTracks.clear();
    this.sensorMeta.clear();
    this.tewaMap.clear();
    this.interceptors = [];
    this.truthBda = [];
    this.visualEffects = [];
    this.logs = [];
    this.missDistances = [];
    this.delayedQueue = [];
    this.activeLaserTargetIdx = -1;
    this.activeJammerTargetIdx = -1;
    this.prevDestroyedSet.clear();
    this.lastAutoEngageSimSec = -99;
    this.lastCiwsFireTimeByTrack.clear();
    this.backstopWarnedTracks.clear();
    this.historyBuffer.reset();
    this.firstDetectedTracks.clear();
    this.prevCusumByTrack.clear();
    this.lastSensorUpdateByTrack.clear();

    this.kernel.initKernel(def.seed + (wave - 1) * 7919);
    this.kernel.setEnvironment(this.timeOfDay, this.fogDensity, this.humidityPct);
    this.kernel.setSelectedTrack(this.selectedTrackIdx);
    this.lastActionByTrack.clear();

    for (const [nodeId, hp] of Object.entries(def.initialNodeHpOverrides)) {
      const idx = NODE_INDEX_TO_ID.indexOf(nodeId as NodeId);
      if (idx >= 0 && hp !== undefined) {
        this.kernel.setNodeState(idx, hp, -1);
        if (hp <= 0) this.prevDestroyedSet.add(nodeId as NodeId);
      }
    }

    const angleOffset = (wave - 1) * 0.28;
    const cosA = Math.cos(angleOffset);
    const sinA = Math.sin(angleOffset);

    for (const t of def.targets) {
      const rx = wave > 1 ? t.x * cosA - t.z * sinA : t.x;
      const rz = wave > 1 ? t.x * sinA + t.z * cosA : t.z;
      const rvx = wave > 1 ? t.vx * cosA - t.vz * sinA : t.vx;
      const rvz = wave > 1 ? t.vx * sinA + t.vz * cosA : t.vz;

      this.kernel.spawnTruthTargetEx(
        t.idx,
        rx,
        t.y,
        rz,
        rvx,
        t.vy,
        rvz,
        t.rcsM2,
        t.rfWatts,
        t.warheadKg,
        t.targetNodeIdx,
        t.signatureClass
      );
    }

    this.nodes = this.kernel.readNodeStates();
    this.truthBda = this.kernel.readGroundTruthBda();
    this.batteryForecast = this.kernel.readBatteryForecast();
    this.particles = this.kernel.readParticles();
    this.conformal = this.kernel.readConformal();
    this.stepTickCounter = 0;
    this.shadowWhatIf = null;
    if (this.extraCivilSlots.length > 0) {
      for (let i = 0; i < this.extraCivilSlots.length; i++) {
        const ac = this.extraCivilSlots[i];
        this.kernel.spawnTruthTargetEx(
          12 + i,
          ac.x,
          ac.y,
          ac.z,
          ac.vx,
          0,
          ac.vz,
          8.5,
          25.0,
          0,
          -1,
          2
        );
      }
    }

    this.pushLog("INFO", `Wave ${wave} initialized: ${def.title}`);
    if (this.nodes.RADAR_XTAR3D.hp <= 0) {
      this.pushLog(
        "ALERT",
        "CASCADE: NODE-01 X-TAR3D Radar OFFLINE — routing via NODE-03 Passive RF & NODE-02 EO/IR."
      );
      this.historyBuffer.recordEvent({
        simTimeSec: this.simTimeSec,
        kind: "REGIME",
        label: "NODE-01 Radar Offline — Passive RF/EO Failover",
        severity: "critical",
      });
    }
    this.historyBuffer.recordFrame({
      simTimeSec: this.simTimeSec,
      tracks: this.getTracks(),
      nodes: this.nodes,
      interceptors: this.interceptors,
      force: true,
    });
  }

  advanceNextWave(): void {
    this.loadScenario(this.scenarioId, this.waveNumber + 1);
  }

  private pushLog(level: EngagementLogEntry["level"], message: string): void {
    this.logs.unshift({
      id: this.nextIdCounter++,
      timeSec: Number(this.simTimeSec.toFixed(1)),
      level,
      message,
    });
    if (this.logs.length > 40) this.logs.length = 40;
  }

  step(dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0.005), 0.1);
    this.simTimeSec += safeDt;

    if (this.activeLaserTargetIdx >= 0) {
      const t = this.fusedTracks.get(this.activeLaserTargetIdx);
      if (!t || t.targetStatusObs === 2 || this.nodes.EOIR_HEL_MSU.hp <= 0) {
        this.activeLaserTargetIdx = -1;
      }
    }
    if (this.activeJammerTargetIdx >= 0) {
      const t = this.fusedTracks.get(this.activeJammerTargetIdx);
      if (!t || t.targetStatusObs !== 0 || this.nodes.ESM_RF_JAMMER.hp <= 0) {
        this.activeJammerTargetIdx = -1;
      }
    }

    this.kernel.setSelectedTrack(this.selectedTrackIdx);
    this.kernel.stepSensorsAndTruth({
      dt: safeDt,
      radarOnline: this.nodes.RADAR_XTAR3D.hp > 0,
      esmOnline: this.nodes.ESM_RF_JAMMER.hp > 0,
      jammerActive: this.activeJammerTargetIdx >= 0,
      jammerPowerW: 320.0,
      laserActive: this.activeLaserTargetIdx >= 0,
      laserTargetIdx: this.activeLaserTargetIdx,
      laserPowerW: 30000.0,
    });

    this.nodes = this.kernel.readNodeStates();
    this.interceptors = this.kernel.readInterceptors();
    this.truthBda = this.kernel.readGroundTruthBda();
    this.particles = this.kernel.readParticles();
    this.conformal = this.kernel.readConformal();

    this.stepTickCounter++;
    if (this.stepTickCounter % 8 === 1) {
      this.kernel.runMctsPlan();
      this.mctsPlan = this.kernel.readMctsPlan();
    }

    const rawObs = this.kernel.readObservations();
    const obsByIdx = new Map<number, RawTargetObservation>(
      rawObs.map((o) => [o.targetIndex, o])
    );
    const preds = this.kernel.readPredictions();
    const freshForecast = this.kernel.readBatteryForecast();

    const freshTracks: FusedTrack[] = [];
    for (const p of preds) {
      const o = obsByIdx.get(p.idx);
      const prevMeta = this.sensorMeta.get(p.idx) ?? {
        confirmedHits: 0,
        snrDb: -99,
        rfDetected: false,
        eoirDetected: false,
        radarDetected: false,
        acousticDetected: false,
        acousticHz: 0,
        acousticDelayS: 0,
        dazzled: false,
        opticalBirdHint: false,
        iffConfirmed: false,
        jsDb: -99,
        laserEnergyNorm: 0,
        jamProgressNorm: 0,
        targetStatusObs: 0,
        coasting: false,
      };

      const anyHit = Boolean(o && o.detMask > 0);
      const nextHits = anyHit ? prevMeta.confirmedHits + 1 : prevMeta.confirmedHits;
      const meta: TrackSensorMeta = {
        confirmedHits: nextHits,
        snrDb: o ? o.snrDb : prevMeta.snrDb,
        rfDetected: o ? o.rfDet : false,
        eoirDetected: o ? o.eoirDet : false,
        radarDetected: o ? o.radarDet : false,
        acousticDetected: o ? o.acousticDet : false,
        acousticHz: o && o.acousticDet ? o.acousticHz : prevMeta.acousticHz,
        acousticDelayS: o && o.acousticDet ? o.acousticDelayS : prevMeta.acousticDelayS,
        dazzled: o ? o.dazzled : prevMeta.dazzled,
        opticalBirdHint: o ? (o.eoirDet ? o.opticalBirdHint : prevMeta.opticalBirdHint) : prevMeta.opticalBirdHint,
        iffConfirmed: o ? (o.iffConfirmed || prevMeta.iffConfirmed) : prevMeta.iffConfirmed,
        jsDb: o ? o.jsDb : prevMeta.jsDb,
        laserEnergyNorm: o ? o.laserEnergyNorm : prevMeta.laserEnergyNorm,
        jamProgressNorm: o ? o.jamProgressNorm : prevMeta.jamProgressNorm,
        targetStatusObs: o ? o.targetStatusObs : prevMeta.targetStatusObs,
        coasting: !anyHit,
      };
      this.sensorMeta.set(p.idx, meta);

      const status: FusedTrack["status"] = meta.coasting
        ? "COASTING"
        : meta.confirmedHits >= 3
          ? "CONFIRMED"
          : "TENTATIVE";

      freshTracks.push({
        id: p.idx,
        pos: p.estPos,
        vel: p.estVel,
        acc: p.estAcc,
        covariance: [],
        uncertaintyRadiusM: p.posSigmaM,
        uncertaintyRadius15sM: p.uncertaintyRadius15sM,
        maneuverProbability: p.maneuverProbability,
        flightMode: p.flightMode,
        predictedPath5s: p.predictedPath5s,
        predictedPath10s: p.predictedPath10s,
        predictedPath15s: p.predictedPath15s,
        predictedInterceptPk: p.predictedInterceptPk,
        confirmedHits: meta.confirmedHits,
        status,
        snrDb: meta.snrDb,
        rfDetected: meta.rfDetected,
        eoirDetected: meta.eoirDetected,
        radarDetected: meta.radarDetected,
        acousticDetected: meta.acousticDetected,
        acousticHz: meta.acousticHz,
        acousticDelayS: meta.acousticDelayS,
        dazzled: meta.dazzled,
        opticalBirdHint: meta.opticalBirdHint,
        iffConfirmed: meta.iffConfirmed,
        jsDb: meta.jsDb,
        laserEnergyNorm: meta.laserEnergyNorm,
        jamProgressNorm: meta.jamProgressNorm,
        targetStatusObs: meta.targetStatusObs,
        lastMahalanobisSq: p.maneuverProbability * 10,
        lastUpdateAgeSec: meta.coasting ? safeDt : 0,
        predictedPath: buildSplineFromPrediction(p),
      });
    }

    // NODE-06 HP < 50% injects 450 ms datalink staleness into C2 track view
    const datalinkLatencyMs = computeDatalinkLatencyMs(this.nodes.C2_SKYMASTER);
    if (datalinkLatencyMs >= 450) {
      this.delayedQueue.push({
        deliverAtSec: this.simTimeSec + 0.45,
        tracks: freshTracks,
        forecast: freshForecast,
      });
      while (
        this.delayedQueue.length > 0 &&
        this.delayedQueue[0].deliverAtSec <= this.simTimeSec
      ) {
        const pkt = this.delayedQueue.shift()!;
        this.fusedTracks = new Map(pkt.tracks.map((t) => [t.id, t]));
        this.batteryForecast = pkt.forecast;
      }
    } else {
      this.delayedQueue = [];
      this.fusedTracks = new Map(freshTracks.map((t) => [t.id, t]));
      this.batteryForecast = freshForecast;
    }

    this.tewaMap.clear();
    for (const track of this.fusedTracks.values()) {
      this.tewaMap.set(
        track.id,
        evaluateTrackThreatAcrossNodes(track, this.nodes)
      );

      const prevTimes = this.lastSensorUpdateByTrack.get(track.id) ?? {
        RAD: -1,
        ACO: -1,
        "RF-0": -1,
        EO: -1,
      };
      if (track.radarDetected && !this.degradedSensors.has("RADAR_XTAR3D")) {
        prevTimes.RAD = this.simTimeSec;
      }
      if (track.acousticDetected && !this.degradedSensors.has("C2_SKYMASTER")) {
        prevTimes.ACO = this.simTimeSec;
      }
      if (track.rfDetected && !this.degradedSensors.has("ESM_RF_JAMMER")) {
        prevTimes["RF-0"] = this.simTimeSec;
      }
      if (track.eoirDetected && !this.degradedSensors.has("EOIR_HEL_MSU")) {
        prevTimes.EO = this.simTimeSec;
      }
      this.lastSensorUpdateByTrack.set(track.id, prevTimes);

      if (track.confirmedHits >= 3 && !this.firstDetectedTracks.has(track.id)) {
        this.firstDetectedTracks.add(track.id);
        this.historyBuffer.recordEvent({
          simTimeSec: this.simTimeSec,
          kind: "DETECTION",
          trackId: track.id,
          label: `TRK-${String(track.id + 1).padStart(2, "0")} confirmed (${track.snrDb.toFixed(1)} dB)`,
          severity: "info",
        });
      }

      const cusumChanged = Boolean(this.conformal.perTrack[track.id]?.regimeChanged);
      const prevCusum = this.prevCusumByTrack.get(track.id) ?? false;
      if (cusumChanged && !prevCusum) {
        this.historyBuffer.recordEvent({
          simTimeSec: this.simTimeSec,
          kind: "CUSUM_CHANGE",
          trackId: track.id,
          label: `TRK-${String(track.id + 1).padStart(2, "0")} CUSUM maneuver regime shift`,
          severity: "caution",
        });
      }
      this.prevCusumByTrack.set(track.id, cusumChanged);
    }

    this.handleKernelEvents(this.kernel.consumeEvents());

    for (const node of Object.values(this.nodes)) {
      if (node.hp <= 0 && !this.prevDestroyedSet.has(node.id)) {
        this.prevDestroyedSet.add(node.id);
        this.pushLog(
          "ALERT",
          `NODE DESTROYED: ${node.code} (${node.label}) offline! Cascade failover active.`
        );
        this.historyBuffer.recordEvent({
          simTimeSec: this.simTimeSec,
          kind: "REGIME",
          label: `${node.code} destroyed — cascade failover`,
          severity: "critical",
        });
      }
    }

    this.visualEffects = this.visualEffects
      .map((fx) => ({ ...fx, ageSec: fx.ageSec + safeDt }))
      .filter((fx) => fx.ageSec < fx.maxAgeSec);

    if (this.autoEngage) {
      this.runAutonomousEngage();
    }

    this.historyBuffer.recordFrame({
      simTimeSec: this.simTimeSec,
      tracks: this.getTracks(),
      nodes: this.nodes,
      interceptors: this.interceptors,
    });
  }

  private runAutonomousEngage(): void {
    if (this.simTimeSec - this.lastAutoEngageSimSec < 0.45) return;
    const tracks = this.getTracks();
    for (const track of tracks) {
      if (track.targetStatusObs !== 0) continue;
      if (track.confirmedHits < 3) continue;
      if (track.opticalBirdHint || track.iffConfirmed) continue;

      const alreadyJammed = this.activeJammerTargetIdx === track.id;
      const alreadyLased = this.activeLaserTargetIdx === track.id;
      const hasVlsInFlight = this.interceptors.some(
        (m) => m.targetIdx === track.id
      );
      const lastCiws = this.lastCiwsFireTimeByTrack.get(track.id) ?? -99;
      const recentCiws = this.simTimeSec - lastCiws < 0.65;

      if (alreadyJammed || alreadyLased || hasVlsInFlight || recentCiws) {
        continue;
      }

      const speedMps = Math.hypot(track.vel.x, track.vel.y, track.vel.z);
      const distCiws = distance3D(track.pos, this.nodes.CIWS_35MM_GUN.pos);

      // Priority rule for DARK SWARM / RF-silent close targets (< 2.2 km):
      // Fire 35mm AHEAD CIWS bursts unless a civilian house lies in the 1200m backstop cone!
      if (!track.rfDetected && distCiws <= 2200) {
        const aimPoint = computeLeadInterceptPoint(
          track.pos,
          track.vel,
          this.nodes.CIWS_35MM_GUN.pos,
          1050
        );
        const houseId = this.kernel.checkCiwsBackstop(aimPoint);
        if (
          houseId < 0 &&
          this.nodes.CIWS_35MM_GUN.hp > 0 &&
          this.nodes.CIWS_35MM_GUN.ammo >= 12
        ) {
          this.engageTrack(track.id, "HARD_KILL_35MM_CIWS", true);
          this.lastAutoEngageSimSec = this.simTimeSec;
          return;
        }
        if (houseId >= 0 && !this.backstopWarnedTracks.has(track.id)) {
          this.backstopWarnedTracks.add(track.id);
          this.pushLog(
            "WARN",
            `ROE_LOCK: HOUSE-${String(houseId).padStart(2, "0")} in CIWS backstop for TRK-${String(track.id + 1).padStart(2, "0")} — escalating to 30 kW HEL / VLS.`
          );
        }
      }

      if (
        this.nodes.ESM_RF_JAMMER.hp > 0 &&
        this.activeJammerTargetIdx < 0 &&
        track.rfDetected &&
        distance3D(track.pos, this.nodes.ESM_RF_JAMMER.pos) <= 6000
      ) {
        this.engageTrack(track.id, "SOFT_KILL_EW_JAM", true);
        this.lastAutoEngageSimSec = this.simTimeSec;
        return;
      }

      if (
        this.nodes.EOIR_HEL_MSU.hp > 0 &&
        this.activeLaserTargetIdx < 0 &&
        distance3D(track.pos, this.nodes.EOIR_HEL_MSU.pos) <= 3000
      ) {
        this.engageTrack(track.id, "DIRECTED_ENERGY_HEL", true);
        this.lastAutoEngageSimSec = this.simTimeSec;
        return;
      }

      if (
        this.nodes.VLS_SKYKNIGHT.hp > 0 &&
        this.nodes.VLS_SKYKNIGHT.ammo > 0 &&
        this.interceptors.length < MAX_INTERCEPTORS &&
        speedMps >= 25 &&
        distance3D(track.pos, this.nodes.VLS_SKYKNIGHT.pos) <= 10000
      ) {
        this.engageTrack(track.id, "HARD_KILL_VLS_MISSILE", true);
        this.lastAutoEngageSimSec = this.simTimeSec;
        return;
      }

      if (
        this.nodes.CIWS_35MM_GUN.hp > 0 &&
        this.nodes.CIWS_35MM_GUN.ammo >= 12 &&
        distCiws <= 4000
      ) {
        this.engageTrack(track.id, "HARD_KILL_35MM_CIWS", true);
        this.lastAutoEngageSimSec = this.simTimeSec;
        return;
      }
    }
  }

  private handleKernelEvents(events: KernelEvent[]): void {
    for (const ev of events) {
      if (ev.type === 1) {
        const hitNode =
          ev.nodeIdx >= 0 ? NODE_INDEX_TO_ID[ev.nodeIdx] : "PERIMETER";
        this.pushLog(
          "ALERT",
          `IMPACT: Target-${String(ev.targetIdx + 1).padStart(2, "0")} detonated (${ev.value1.toFixed(1)} kg TNT) near ${hitNode}! Max blast dmg ${ev.value2.toFixed(0)} HP.`
        );
        this.visualEffects.push({
          id: this.nextIdCounter++,
          kind: "WARHEAD_BLAST",
          origin: ev.pos,
          target: ev.pos,
          ageSec: 0,
          maxAgeSec: 1.8,
          hit: true,
        });
      } else if (ev.type === 2) {
        const hit = ev.value2 === 1.0;
        this.missDistances.push(ev.value1);
        const rec = this.lastActionByTrack.get(ev.targetIdx);
        if (rec) this.rlPolicy.recordOutcome(rec.action, rec.ctx, hit);
        this.pushLog(
          hit ? "AUTH" : "WARN",
          `VLS SKYKNIGHT ${hit ? "INTERCEPT KILL" : ev.value2 === 5.0 ? "TERRAIN CRASH" : "BURNOUT MISS"} on Track-${String(ev.targetIdx + 1).padStart(2, "0")} (d_miss = ${ev.value1.toFixed(1)} m).`
        );
        this.visualEffects.push({
          id: this.nextIdCounter++,
          kind: "VLS_INTERCEPT",
          origin: ev.pos,
          target: ev.pos,
          ageSec: 0,
          maxAgeSec: 1.4,
          hit,
        });
      } else if (ev.type === 3) {
        const hit = ev.value2 > 0.5;
        this.missDistances.push(ev.value1);
        const rec = this.lastActionByTrack.get(ev.targetIdx);
        if (rec) this.rlPolicy.recordOutcome(rec.action, rec.ctx, hit);
        this.pushLog(
          hit ? "AUTH" : "WARN",
          `35mm AHEAD BURST ${hit ? "KILL" : "DISPERSION MISS"} on Track-${String(ev.targetIdx + 1).padStart(2, "0")} (d_miss = ${ev.value1.toFixed(1)} m).`
        );
        this.visualEffects.push({
          id: this.nextIdCounter++,
          kind: "CIWS_AIRBURST",
          origin: {
            x: this.nodes.CIWS_35MM_GUN.pos.x,
            y: this.nodes.CIWS_35MM_GUN.pos.y,
            z: this.nodes.CIWS_35MM_GUN.pos.z,
          },
          target: ev.pos,
          ageSec: 0,
          maxAgeSec: 1.1,
          hit,
        });
      } else if (ev.type === 4) {
        if (ev.value2 === 2.0) {
          this.pushLog(
            "AUTH",
            `OPTICAL DAZZLE LOCK on Track-${String(ev.targetIdx + 1).padStart(2, "0")} — FPV camera blinded.`
          );
        } else {
          this.activeLaserTargetIdx = -1;
          const rec = this.lastActionByTrack.get(ev.targetIdx);
          if (rec) this.rlPolicy.recordOutcome(rec.action, rec.ctx, true);
          this.pushLog(
            "AUTH",
            `30kW HEL THERMAL KILL on Track-${String(ev.targetIdx + 1).padStart(2, "0")} (18 kJ fluence reached).`
          );
        }
      } else if (ev.type === 5) {
        this.activeJammerTargetIdx = -1;
        const rec = this.lastActionByTrack.get(ev.targetIdx);
        if (rec) this.rlPolicy.recordOutcome(rec.action, rec.ctx, true);
        this.pushLog(
          "AUTH",
          `EW JAMMER FAILSAFE LOCK on Track-${String(ev.targetIdx + 1).padStart(2, "0")} (J/S ${ev.value1.toFixed(1)} dB >= 14 dB).`
        );
      }
    }
  }

  engageTrack(
    trackId: number,
    effector: EffectorAction,
    operatorApproved = true
  ): { authorized: boolean; reason: string } {
    const track = this.fusedTracks.get(trackId);
    if (!track) {
      return {
        authorized: false,
        reason: "NO_TRACK: Select an active track first",
      };
    }
    if (track.targetStatusObs === 2) {
      return {
        authorized: false,
        reason: "TARGET_NEUTRALIZED: Track already destroyed",
      };
    }

    let nodeId: NodeId = "C2_SKYMASTER";
    if (effector === "SOFT_KILL_EW_JAM") nodeId = "ESM_RF_JAMMER";
    else if (effector === "DIRECTED_ENERGY_HEL" || effector === "OPTICAL_DAZZLE") {
      nodeId = "EOIR_HEL_MSU";
    }
    else if (effector === "HARD_KILL_VLS_MISSILE") nodeId = "VLS_SKYKNIGHT";
    else if (effector === "HARD_KILL_35MM_CIWS") nodeId = "CIWS_35MM_GUN";

    const effectorNode = this.nodes[nodeId];
    let collateralHouseId = -1;
    let aimPoint: Vec3 = track.pos;
    if (effector === "HARD_KILL_35MM_CIWS") {
      aimPoint = computeLeadInterceptPoint(
        track.pos,
        track.vel,
        effectorNode.pos,
        1050
      );
      collateralHouseId = this.kernel.checkCiwsBackstop(aimPoint);
    }

    const roe = checkRoeAuthorization({
      operatorApproved,
      confirmedHits: track.confirmedHits,
      isBiologicalBird: track.opticalBirdHint,
      isFriendlyIff: track.iffConfirmed,
      effectorNodeHp: effectorNode.hp,
      ammoRemaining: effectorNode.ammo,
      collateralHouseId,
    });

    if (!roe.authorized) {
      this.pushLog(
        "WARN",
        `Track-${String(trackId + 1).padStart(2, "0")} ${roe.reason}`
      );
      this.historyBuffer.recordEvent({
        simTimeSec: this.simTimeSec,
        kind: "ROE_VETO",
        trackId,
        label: `TRK-${String(trackId + 1).padStart(2, "0")} ${roe.reason}`,
        severity: "caution",
      });
      return roe;
    }

    const distToEffector = distance3D(track.pos, effectorNode.pos);

    const rlCtx: LinUcbContextInput = {
      rangeM: distance3D(track.pos, this.nodes.C2_SKYMASTER.pos),
      closingSpeedMps: Math.hypot(track.vel.x, track.vel.y, track.vel.z),
      rfDetected: track.rfDetected,
      maskEtaS: this.batteryForecast.terrainMaskEtaSeconds,
      maneuverProb: track.maneuverProbability ?? 0.2,
      humidityExtinction: Math.min(1, this.fogDensity + 0.002 * this.humidityPct),
      vlsAmmoFrac: this.nodes.VLS_SKYKNIGHT.ammo / 12,
      houseCollateralRisk: collateralHouseId >= 0,
      isFriendlyIff: Boolean(track.iffConfirmed),
      isBiologicalBird: track.opticalBirdHint,
    };
    this.lastActionByTrack.set(trackId, { action: effector, ctx: rlCtx });

    if (effector === "OPTICAL_DAZZLE") {
      if (distToEffector > 1800) {
        const msg = `OUT_OF_ENVELOPE: Range ${Math.round(distToEffector)} m exceeds 1,800 m Optical Dazzle beam limit.`;
        this.pushLog("WARN", msg);
        return { authorized: false, reason: msg };
      }
      const ok = this.kernel.activateDazzle(trackId);
      if (!ok) {
        const msg = "DAZZLE_OCCLUDED: Terrain or node status prevents optical dazzle.";
        this.pushLog("WARN", msg);
        return { authorized: false, reason: msg };
      }
      this.handleKernelEvents(this.kernel.consumeEvents());
      this.rlPolicy.recordOutcome("OPTICAL_DAZZLE", rlCtx, true);
      return roe;
    }

    if (effector === "SOFT_KILL_EW_JAM") {
      if (!track.rfDetected) {
        const msg =
          "EW_INEFFECTIVE: Target is RF-silent (dark/autonomous); route to HEL/CIWS.";
        this.pushLog("WARN", msg);
        return { authorized: false, reason: msg };
      }
      if (distToEffector > 6000) {
        const msg =
          "OUT_OF_ENVELOPE: Target outside 6 km EW jammer envelope.";
        this.pushLog("WARN", msg);
        return { authorized: false, reason: msg };
      }
      this.activeJammerTargetIdx = trackId;
      this.pushLog(
        "AUTH",
        `AUTHORIZED Tier-1 EW Jamming on Track-${String(trackId + 1).padStart(2, "0")} via NODE-03.`
      );
      return roe;
    }

    if (effector === "DIRECTED_ENERGY_HEL") {
      if (distToEffector > 3000) {
        const msg = `OUT_OF_ENVELOPE: Range ${Math.round(distToEffector)} m exceeds 3,000 m 30 kW HEL limit.`;
        this.pushLog("WARN", msg);
        return { authorized: false, reason: msg };
      }
      this.activeLaserTargetIdx = trackId;
      this.pushLog(
        "AUTH",
        `AUTHORIZED Tier-2 30 kW HEL dwell on Track-${String(trackId + 1).padStart(2, "0")} via NODE-02.`
      );
      return roe;
    }

    if (effector === "HARD_KILL_VLS_MISSILE") {
      if (distToEffector > 10000) {
        const msg =
          "OUT_OF_ENVELOPE: Target beyond 10 km SkyKnight VLS range.";
        this.pushLog("WARN", msg);
        return { authorized: false, reason: msg };
      }
      const mIdx = this.kernel.launchInterceptor(trackId);
      if (mIdx < 0) {
        return {
          authorized: false,
          reason: "LAUNCHER_BUSY: All VLS guidance channels active",
        };
      }
      this.nodes = this.kernel.readNodeStates();
      this.interceptors = this.kernel.readInterceptors();
      this.pushLog(
        "AUTH",
        `AUTHORIZED Tier-3 SkyKnight VLS launch (#${mIdx + 1}) vs Track-${String(trackId + 1).padStart(2, "0")}.`
      );
      return roe;
    }

    if (effector === "HARD_KILL_35MM_CIWS") {
      if (distToEffector > 4000 || effectorNode.ammo < 12) {
        const msg =
          effectorNode.ammo < 12
            ? "WINCHESTER: CIWS burst requires 12 rounds."
            : `OUT_OF_ENVELOPE: Range ${Math.round(distToEffector)} m exceeds 4,000 m 35 mm AHEAD limit.`;
        this.pushLog("WARN", msg);
        return { authorized: false, reason: msg };
      }
      this.lastCiwsFireTimeByTrack.set(trackId, this.simTimeSec);
      this.kernel.fireCiwsBurst(trackId, aimPoint);
      this.nodes = this.kernel.readNodeStates();
      this.handleKernelEvents(this.kernel.consumeEvents());
      this.pushLog(
        "AUTH",
        `AUTHORIZED Tier-4 35 mm AHEAD 12-rd burst vs Track-${String(trackId + 1).padStart(2, "0")}.`
      );
      return roe;
    }

    return { authorized: true, reason: "Tracking target" };
  }

  getScenarioId(): ScenarioId {
    return this.scenarioId;
  }

  getScenarioSeed(): number {
    return TACTICAL_SCENARIOS[this.scenarioId].seed + (this.waveNumber - 1) * 7919;
  }

  getWaveNumber(): number {
    return this.waveNumber;
  }

  getSimTimeSec(): number {
    return this.simTimeSec;
  }

  getNodes(): Record<NodeId, BatteryNodeState> {
    return this.nodes;
  }

  getExtraNodes(): BatteryNodeState[] {
    return this.kernel.readExtraNodeStates();
  }

  getScenarioControlState() {
    const wind = this.kernel.getWind();
    return {
      simTimeSec: this.simTimeSec,
      seed: this.getScenarioSeed(),
      nodes: [
        ...Object.values(this.nodes).map((node) => ({
          instanceId: node.id,
          kind: node.id,
          x: node.pos.x,
          y: node.pos.y,
          z: node.pos.z,
          hp: node.hp,
          maxHp: node.maxHp,
          ammo: node.ammo,
        })),
        ...this.getExtraNodes().map((node) => ({
          instanceId: node.instanceId ?? node.code,
          kind: node.id,
          x: node.pos.x,
          y: node.pos.y,
          z: node.pos.z,
          hp: node.hp,
          maxHp: node.maxHp,
          ammo: node.ammo,
        })),
      ],
      aircraft: this.truthBda.filter((t) => t.active).map((t) => ({
        idx: t.idx,
        kind: t.signatureClass === 1 ? "AVIAN" as const : t.signatureClass === 2 ? "CIVIL" as const : "DRONE" as const,
        x: t.pos.x,
        y: t.pos.y,
        z: t.pos.z,
        vx: t.vel.x,
        vy: t.vel.y,
        vz: t.vel.z,
        status: t.status,
      })),
      fogDensity: this.fogDensity,
      windSpeedMps: Math.hypot(wind.x, wind.z),
      windDirDeg: (Math.atan2(wind.z, wind.x) * 180 / Math.PI + 360) % 360,
    };
  }

  applyScenarioEdit(plan: ScenarioEditPlan, prompt: string): void {
    const nodeCounts = new Map<NodeId, number>();
    for (const request of plan.nodeCounts) {
      if (nodeCounts.has(request.kind)) throw new Error(`Duplicate node count for ${request.kind}`);
      nodeCounts.set(request.kind, request.count);
    }
    const aircraftCounts = new Map<"DRONE" | "AVIAN" | "CIVIL", number>();
    for (const request of plan.aircraftCounts) {
      if (aircraftCounts.has(request.kind)) throw new Error(`Duplicate aircraft count for ${request.kind}`);
      aircraftCounts.set(request.kind, request.count);
    }
    if (plan.clarification || (!nodeCounts.size && !aircraftCounts.size && plan.fogDensity === null && plan.windSpeedMps === null)) {
      throw new Error(plan.clarification ?? "The request did not contain a supported scene edit.");
    }

    const extraNodes = this.getExtraNodes();
    const extraCounts = new Map<NodeId, number>();
    for (const node of extraNodes) extraCounts.set(node.id, (extraCounts.get(node.id) ?? 0) + 1);
    const totalNodeCount = 6 + extraNodes.length;
    const proposedNodeCount = totalNodeCount + Array.from(nodeCounts, ([kind, count]) =>
      count - 1 - (extraCounts.get(kind) ?? 0)
    ).reduce((sum, delta) => sum + delta, 0);
    if (proposedNodeCount > MAX_NODE_INSTANCES) throw new Error(`Node capacity is ${MAX_NODE_INSTANCES}.`);

    const currentAircraft = this.truthBda.filter((t) => t.active && t.status !== 2);
    const kindOf = (t: TruthTargetSnapshot) => t.signatureClass === 1 ? "AVIAN" : t.signatureClass === 2 ? "CIVIL" : "DRONE";
    const proposedAircraft = new Map<"DRONE" | "AVIAN" | "CIVIL", number>();
    for (const kind of ["DRONE", "AVIAN", "CIVIL"] as const) {
      proposedAircraft.set(kind, aircraftCounts.get(kind) ?? currentAircraft.filter((t) => kindOf(t) === kind).length);
    }
    const totalAircraft = Array.from(proposedAircraft.values()).reduce((sum, count) => sum + count, 0);
    if (totalAircraft > MAX_TARGETS) throw new Error(`Aircraft capacity is ${MAX_TARGETS}.`);

    const plannedNodePlacements = plan.nodePositions.map((item) => {
      if (item.positions.length !== nodeCounts.get(item.kind)) {
        throw new Error(`Provide exactly the requested number of positions for ${item.kind}.`);
      }
      return item;
    });
    const positionByKind = new Map(plannedNodePlacements.map((item) => [item.kind, item.positions]));
    const seed = this.getScenarioSeed();
    const windBefore = this.kernel.getWind();
    this.lastScenarioEditUndo = {
      targets: this.truthBda.map((target) => ({ ...target, pos: { ...target.pos }, vel: { ...target.vel } })),
      extraNodes: extraNodes.map((node) => ({ ...node, pos: { ...node.pos } })),
      fogDensity: this.fogDensity,
      windVx: windBefore.x,
      windVz: windBefore.z,
    };

    for (const [kind, desired] of nodeCounts) {
      const existing = extraNodes.filter((node) => node.id === kind);
      const remove = Math.max(0, existing.length + 1 - desired);
      for (const node of (remove > 0 ? existing.slice(-remove) : []).reverse()) {
        const slot = Number(node.instanceId?.split("#").at(-1)) + 4;
        if (Number.isInteger(slot)) this.kernel.setNodeInstance(slot, NODE_INDEX_TO_ID.indexOf(kind), null);
      }
      const keep = Math.min(existing.length, Math.max(0, desired - 1));
      const add = Math.max(0, desired - 1 - keep);
      const currentSlots = new Set(this.kernel.readExtraNodeStates().map((node) =>
        Number(node.instanceId?.split("#").at(-1)) + 4
      ));
      for (let offset = 0; offset < add; offset++) {
        let slot = -1;
        for (let candidate = 6; candidate < MAX_NODE_INSTANCES; candidate++) {
          if (!currentSlots.has(candidate)) { slot = candidate; break; }
        }
        if (slot < 0) throw new Error(`Node capacity is ${MAX_NODE_INSTANCES}.`);
        currentSlots.add(slot);
        const instanceNo = slot - 6 + 2;
        const angle = ((seed * 31 + instanceNo * 137 + NODE_INDEX_TO_ID.indexOf(kind) * 19) % 360) * Math.PI / 180;
        const radius = 2200 + instanceNo * 170;
        const explicit = positionByKind.get(kind)?.[keep + offset];
        const pos = explicit ?? { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };
        this.kernel.setNodeInstance(slot, NODE_INDEX_TO_ID.indexOf(kind), { x: pos.x, y: 0, z: pos.z });
      }
    }

    const removals: number[] = [];
    const additions: Array<{ kind: "DRONE" | "AVIAN" | "CIVIL"; ordinal: number }> = [];
    for (const kind of ["DRONE", "AVIAN", "CIVIL"] as const) {
      const matching = currentAircraft.filter((target) => kindOf(target) === kind).sort((a, b) => b.idx - a.idx);
      const desired = proposedAircraft.get(kind) ?? 0;
      for (const target of matching.slice(desired)) removals.push(target.idx);
      for (let ordinal = matching.length; ordinal < desired; ordinal++) additions.push({ kind, ordinal });
    }
    for (const idx of removals) this.kernel.removeTruthTarget(idx);
    const removed = new Set(removals);
    const availableSlots = this.truthBda
      .filter((target) => target.status === 2 || removed.has(target.idx))
      .map((target) => target.idx);
    for (let slot = 0; slot < MAX_TARGETS; slot++) {
      if (!this.truthBda.some((target) => target.idx === slot)) availableSlots.push(slot);
    }
    let randomState = (seed ^ (seed >>> 16)) >>> 0;
    const nextRandom = () => {
      randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
      return randomState / 0x100000000;
    };
    const explicitDirection = plan.aircraftApproachDirectionDeg === null
      ? null
      : plan.aircraftApproachDirectionDeg * Math.PI / 180;
    for (const addition of additions) {
      const idx = availableSlots.shift();
      if (idx === undefined) throw new Error(`Aircraft capacity is ${MAX_TARGETS}.`);
      const angle = explicitDirection ?? nextRandom() * Math.PI * 2;
      const radius = 3800 + nextRandom() * 1800;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const speed = addition.kind === "CIVIL" ? 110 : addition.kind === "AVIAN" ? 14 : 42 + nextRandom() * 18;
      const signatureClass = addition.kind === "CIVIL" ? 2 : addition.kind === "AVIAN" ? 1 : 0;
      const targetNode = Math.floor(nextRandom() * 6);
      this.kernel.spawnTruthTargetEx(
        idx, x, getTerrainHeight(x, z) + (addition.kind === "CIVIL" ? 1200 : addition.kind === "AVIAN" ? 45 : 250), z,
        -Math.cos(angle) * speed, 0, -Math.sin(angle) * speed,
        addition.kind === "CIVIL" ? 1.2 : addition.kind === "AVIAN" ? 0.015 : 0.075,
        addition.kind === "CIVIL" ? 25 : addition.kind === "AVIAN" ? 0 : 0.4,
        addition.kind === "DRONE" ? 8.5 : 0,
        addition.kind === "CIVIL" || addition.kind === "AVIAN" ? -1 : targetNode,
        signatureClass as 0 | 1 | 2
      );
    }

    if (plan.fogDensity !== null) this.setEnvironment(this.timeOfDay, plan.fogDensity, this.humidityPct);
    if (plan.windSpeedMps !== null) {
      const angle = (this.getScenarioControlState().windDirDeg * Math.PI) / 180;
      this.setWind(Math.cos(angle) * plan.windSpeedMps, Math.sin(angle) * plan.windSpeedMps);
    }

    this.nodes = this.kernel.readNodeStates();
    this.truthBda = this.kernel.readGroundTruthBda();
    this.kernel.runMctsPlan();
    this.mctsPlan = this.kernel.readMctsPlan();
    this.shadowWhatIf = null;
    const applied = JSON.stringify({
      nodeCounts: plan.nodeCounts,
      nodePositions: plan.nodePositions,
      aircraftCounts: plan.aircraftCounts,
      aircraftApproachDirectionDeg: plan.aircraftApproachDirectionDeg,
      fogDensity: plan.fogDensity,
      windSpeedMps: plan.windSpeedMps,
    });
    this.recordAuditEntry({
      id: `scenario-${Date.now()}-${seed}`,
      timestampIso: new Date().toISOString(),
      simTimeSec: this.simTimeSec,
      action: "SCENARIO_EDIT",
      authorized: true,
      reason: JSON.stringify({ prompt, model: plan.modelUsed ?? plan.aiSource, seed, applied }),
      operatorMode: "STANDARD",
    });
    this.pushLog("INFO", `What-if applied at ${this.simTimeSec.toFixed(2)}s: ${plan.rationale}`);
  }

  undoLastScenarioEdit(): boolean {
    const undo = this.lastScenarioEditUndo;
    if (!undo) return false;
    for (const target of this.truthBda) {
      if (target.active) this.kernel.removeTruthTarget(target.idx);
    }
    for (const target of undo.targets) {
      if (!target.active) continue;
      const kind = target.signatureClass ?? 0;
      this.kernel.spawnTruthTargetEx(
        target.idx,
        target.pos.x,
        target.pos.y,
        target.pos.z,
        target.vel.x,
        target.vel.y,
        target.vel.z,
        target.rcsM2 ?? (kind === 2 ? 1.2 : kind === 1 ? 0.015 : 0.075),
        target.rfWatts ?? (kind === 2 ? 25 : 0.4),
        target.warheadKg ?? (kind === 0 ? 8.5 : 0),
        kind === 2 || kind === 1 ? -1 : 0,
        kind
      );
      if (target.status === 2) this.kernel.destroyTruthTarget(target.idx);
    }
    for (const node of this.kernel.readExtraNodeStates()) {
      const slot = Number(node.instanceId?.split("#").at(-1)) + 4;
      this.kernel.setNodeInstance(slot, NODE_INDEX_TO_ID.indexOf(node.id), null);
    }
    for (const node of undo.extraNodes) {
      const slot = Number(node.instanceId?.split("#").at(-1)) + 4;
      this.kernel.setNodeInstance(
        slot,
        NODE_INDEX_TO_ID.indexOf(node.id),
        node.pos,
        node.hp,
        node.ammo
      );
    }
    this.setEnvironment(this.timeOfDay, undo.fogDensity, this.humidityPct);
    this.setWind(undo.windVx, undo.windVz);
    this.nodes = this.kernel.readNodeStates();
    this.truthBda = this.kernel.readGroundTruthBda();
    this.kernel.runMctsPlan();
    this.mctsPlan = this.kernel.readMctsPlan();
    this.shadowWhatIf = null;
    this.lastScenarioEditUndo = null;
    this.pushLog("INFO", `Undid the last what-if edit at ${this.simTimeSec.toFixed(2)}s.`);
    this.recordAuditEntry({
      id: `scenario-undo-${Date.now()}`,
      timestampIso: new Date().toISOString(),
      simTimeSec: this.simTimeSec,
      action: "SCENARIO_EDIT",
      authorized: true,
      reason: "Undid the last Gemini scenario edit.",
      operatorMode: "STANDARD",
    });
    return true;
  }

  getTracks(): FusedTrack[] {
    return Array.from(this.fusedTracks.values()).sort((a, b) => {
      const scoreA = this.tewaMap.get(a.id)?.cascadeScore ?? 0;
      const scoreB = this.tewaMap.get(b.id)?.cascadeScore ?? 0;
      return scoreB - scoreA;
    });
  }

  getTewa(trackId: number): TrackTewaAssessment | undefined {
    return this.tewaMap.get(trackId);
  }

  getBatteryForecast(): BatteryCounterfactualForecast {
    return this.batteryForecast;
  }

  getInterceptors(): InterceptorSnapshot[] {
    return this.interceptors;
  }

  getTruthBda(): TruthTargetSnapshot[] {
    return this.truthBda;
  }

  getVisualEffects(): VisualBurstEffect[] {
    return this.visualEffects;
  }

  getActiveLaserTargetIdx(): number {
    return this.activeLaserTargetIdx;
  }

  getActiveJammerTargetIdx(): number {
    return this.activeJammerTargetIdx;
  }

  getEngagementLog(): EngagementLogEntry[] {
    return this.logs;
  }

  getParticles(): ParticleCloudSnapshot[] {
    return this.particles;
  }

  getConformal(): ConformalStatusSnapshot {
    return this.conformal;
  }

  getMctsPlan(): MctsPlanSnapshot {
    return this.mctsPlan;
  }

  getShadowWhatIf(): ShadowWhatIfSnapshot | null {
    return this.shadowWhatIf;
  }

  getRlStats(): RlPolicyStats {
    return this.rlPolicy.getStats();
  }

  getRlRecommendation(trackId: number): {
    action: EffectorAction;
    ucbScore: number;
    roeBlocked: EffectorAction[];
  } | null {
    const track = this.fusedTracks.get(trackId);
    if (!track) return null;
    const collHouse = this.kernel.checkCiwsBackstop(track.pos);
    return this.rlPolicy.selectAction({
      rangeM: distance3D(track.pos, this.nodes.C2_SKYMASTER.pos),
      closingSpeedMps: Math.hypot(track.vel.x, track.vel.y, track.vel.z),
      rfDetected: track.rfDetected,
      maskEtaS: this.batteryForecast.terrainMaskEtaSeconds,
      maneuverProb: track.maneuverProbability ?? 0.2,
      humidityExtinction: Math.min(1, this.fogDensity + 0.002 * this.humidityPct),
      vlsAmmoFrac: this.nodes.VLS_SKYKNIGHT.ammo / 12,
      houseCollateralRisk: collHouse >= 0,
      isFriendlyIff: Boolean(track.iffConfirmed),
      isBiologicalBird: track.opticalBirdHint,
    });
  }

  exportIntelligenceReport(): Record<string, unknown> {
    return {
      generatedAtIso: new Date().toISOString(),
      scenarioId: this.scenarioId,
      waveNumber: this.waveNumber,
      simTimeSec: Number(this.simTimeSec.toFixed(2)),
      bda: this.getBdaMetrics(),
      conformalStatus: {
        targetCoverage: this.conformal.targetCoverage,
        liveEmpiricalCoverage: Number(this.conformal.liveEmpiricalCoverage.toFixed(4)),
        globalAlphaT: Number(this.conformal.globalAlphaT.toFixed(4)),
        cusumAlertActive: this.conformal.cusumAlertActive,
      },
      mctsPlan: this.mctsPlan,
      shadowWhatIf: this.shadowWhatIf,
      tracks: this.getTracks().map((t) => ({
        id: t.id,
        status: t.status,
        pos: t.pos,
        vel: t.vel,
        uncertaintyRadiusM: t.uncertaintyRadiusM,
        iffConfirmed: Boolean(t.iffConfirmed),
        opticalBirdHint: t.opticalBirdHint,
        mctsRecommendation: this.mctsPlan.perTrack[t.id]?.bestAction ?? "TRACK_AND_MONITOR",
        bayesianGoalProbs: this.mctsPlan.perTrack[t.id]?.bayesianGoalProbs ?? [],
      })),
      nodes: this.nodes,
      extraNodes: this.getExtraNodes(),
      engagementLog: this.logs,
      auditTrail: this.auditTrail,
    };
  }

  getBdaMetrics(): BdaMetrics {
    const truthById = new Map(this.truthBda.map((t) => [t.idx, t]));
    let sqErrSum = 0;
    let errCount = 0;

    for (const trk of this.fusedTracks.values()) {
      if (trk.targetStatusObs === 2) continue;
      const truth = truthById.get(trk.id);
      if (truth && truth.status !== 2) {
        const d = distance3D(trk.pos, truth.pos);
        sqErrSum += d * d;
        errCount++;
      }
    }

    const ekfRmseM = errCount > 0 ? Math.sqrt(sqErrSum / errCount) : 0;
    const avgMissDistanceM =
      this.missDistances.length > 0
        ? this.missDistances.reduce((a, b) => a + b, 0) /
          this.missDistances.length
        : null;

    const hostiles = this.truthBda.filter((target) => target.signatureClass === 0);
    const threatsNeutralized = hostiles.filter((target) => target.status !== 0).length;

    const nodesDestroyed = [...Object.values(this.nodes), ...this.getExtraNodes()].filter((n) => n.hp <= 0).length;

    return {
      ekfRmseM,
      avgMissDistanceM,
      threatsNeutralized,
      totalHostiles: hostiles.length,
      nodesDestroyed,
      datalinkLatencyMs: computeDatalinkLatencyMs(this.nodes.C2_SKYMASTER),
    };
  }

  getWaveSummary(): WaveAfterActionSummary {
    const bda = this.getBdaMetrics();
    return {
      waveNumber: this.waveNumber,
      scenarioTitle: TACTICAL_SCENARIOS[this.scenarioId].shortTitle,
      threatsNeutralized: bda.threatsNeutralized,
      totalHostiles: bda.totalHostiles,
      avgMissDistanceM: bda.avgMissDistanceM,
      ekfRmseM: bda.ekfRmseM,
      nodesSurviving: 6 + this.getExtraNodes().length - bda.nodesDestroyed,
      vlsExpended: 12 - this.nodes.VLS_SKYKNIGHT.ammo,
      ciwsExpended: 240 - this.nodes.CIWS_35MM_GUN.ammo,
    };
  }

  recordAuditEntry(entry: OperatorAuditEntry): void {
    this.auditTrail.push(entry);
    if (entry.action === "CONFIRM" && entry.authorized) {
      this.historyBuffer.recordEvent({
        simTimeSec: this.simTimeSec,
        kind: "ENGAGEMENT",
        trackId: entry.trackId,
        label: `Operator committed ${entry.effector ?? "ACTION"}`,
        severity: "info",
      });
    } else if (entry.action === "ROE_VETO") {
      this.historyBuffer.recordEvent({
        simTimeSec: this.simTimeSec,
        kind: "ROE_VETO",
        trackId: entry.trackId,
        label: entry.reason,
        severity: "caution",
      });
    }
  }

  getAuditTrail(): readonly OperatorAuditEntry[] {
    return this.auditTrail;
  }

  getSnapshotAtOffsetSec(offsetSec: number): TrackHistoryFrame | null {
    return this.historyBuffer.getSnapshotAtOffsetSec(offsetSec, this.simTimeSec);
  }

  getTrackHistoryTrail(
    trackId: number,
    atSimTimeSec = this.simTimeSec,
    windowSec = 30
  ): TrackTrailPoint[] {
    return this.historyBuffer.getTrackTrail(trackId, atSimTimeSec, windowSec);
  }

  getAllTrackTrails(
    atSimTimeSec = this.simTimeSec,
    windowSec = 30
  ): Record<number, TrackTrailPoint[]> {
    return this.historyBuffer.getAllTrackTrails(atSimTimeSec, windowSec);
  }

  getTimelineEvents(minSec = -Infinity, maxSec = Infinity): TimelineTickEvent[] {
    return this.historyBuffer.getTimelineEvents(minSec, maxSec);
  }

  getObjectTimelineEvents(entity: SingleSelectedEntity): TimelineTickEvent[] {
    return this.historyBuffer.getObjectTimelineEvents(entity);
  }

  spawnFlankerAt(worldPos: Vec3): number {
    const activeThreatIds = new Set(
      this.truthBda.filter((t) => t.active && t.status !== 2).map((t) => t.idx)
    );
    let slot = -1;
    for (let i = 0; i < 12; i++) {
      if (!activeThreatIds.has(i)) {
        slot = i;
        break;
      }
    }
    if (slot < 0) slot = 11;

    const groundY = getTerrainHeight(worldPos.x, worldPos.z);
    const y = Math.max(groundY + 60, worldPos.y);
    const dist = Math.max(1, Math.hypot(worldPos.x, worldPos.z));
    const speed = 46;
    const vx = (-worldPos.x / dist) * speed;
    const vz = (-worldPos.z / dist) * speed;

    this.kernel.spawnTruthTargetEx(
      slot,
      worldPos.x,
      y,
      worldPos.z,
      vx,
      -5,
      vz,
      0.075,
      0.0, // RF-silent dark flanker
      8.5,
      0, // Target NODE-01 Radar
      0
    );
    this.truthBda = this.kernel.readGroundTruthBda();
    this.pushLog(
      "ALERT",
      `RED-TEAM: Spawned dark flanker at (${Math.round(worldPos.x)}m, ${Math.round(worldPos.z)}m) [slot ${slot + 1}].`
    );
    this.historyBuffer.recordEvent({
      simTimeSec: this.simTimeSec,
      kind: "REGIME",
      trackId: slot,
      label: `Red-Team flanker spawned (TRK-${String(slot + 1).padStart(2, "0")})`,
      severity: "caution",
    });
    return slot;
  }

  sabotageNode(nodeId: NodeId): void {
    const idx = NODE_INDEX_TO_ID.indexOf(nodeId);
    if (idx < 0) return;
    this.kernel.setNodeState(idx, 0, -1);
    this.nodes = this.kernel.readNodeStates();
    this.prevDestroyedSet.add(nodeId);
    this.pushLog(
      "ALERT",
      `RED-TEAM SABOTAGE: ${this.nodes[nodeId].code} (${this.nodes[nodeId].label}) forced offline!`
    );
    this.historyBuffer.recordEvent({
      simTimeSec: this.simTimeSec,
      kind: "REGIME",
      label: `Red-Team sabotage: ${this.nodes[nodeId].code} offline`,
      severity: "critical",
    });
  }

  setSensorDegraded(nodeId: NodeId, degraded: boolean): void {
    if (degraded) {
      this.degradedSensors.add(nodeId);
      this.pushLog("WARN", `SENSOR DEGRADED: ${this.nodes[nodeId]?.code ?? nodeId} down-weighted.`);
    } else {
      this.degradedSensors.delete(nodeId);
      this.pushLog("INFO", `SENSOR RESTORED: ${this.nodes[nodeId]?.code ?? nodeId} nominal.`);
    }
  }

  getDegradedSensors(): NodeId[] {
    return Array.from(this.degradedSensors);
  }

  getTrackSensorEvidence(trackId: number): TrackSensorEvidenceRow[] {
    const track = this.fusedTracks.get(trackId);
    const times = this.lastSensorUpdateByTrack.get(trackId) ?? {
      RAD: -1,
      ACO: -1,
      "RF-0": -1,
      EO: -1,
    };

    const radDeg = this.degradedSensors.has("RADAR_XTAR3D") || this.nodes.RADAR_XTAR3D.hp <= 0;
    const eoDeg = this.degradedSensors.has("EOIR_HEL_MSU") || this.nodes.EOIR_HEL_MSU.hp <= 0;
    const rfDeg = this.degradedSensors.has("ESM_RF_JAMMER") || this.nodes.ESM_RF_JAMMER.hp <= 0;
    const acoDeg = this.degradedSensors.has("C2_SKYMASTER") || this.nodes.C2_SKYMASTER.hp <= 0;

    const rawWeights = [
      track?.radarDetected ? (radDeg ? 0.15 : 0.42) : 0.05,
      track?.acousticDetected ? (acoDeg ? 0.08 : 0.18) : 0.04,
      track?.rfDetected ? (rfDeg ? 0.1 : 0.25) : 0.04,
      track?.eoirDetected ? (eoDeg ? 0.12 : 0.35) : 0.05,
    ];
    const sum = rawWeights.reduce((a, b) => a + b, 0) || 1;

    return [
      {
        sensorId: "RADAR_XTAR3D:RADAR",
        nodeId: "RADAR_XTAR3D",
        code: "RAD",
        modality: "RADAR",
        detected: Boolean(track?.radarDetected),
        lastUpdateSec: times.RAD >= 0 ? times.RAD : this.simTimeSec,
        confidence: track?.radarDetected ? (radDeg ? 0.52 : Math.min(0.99, Math.max(0.45, (track.snrDb - 5) / 25))) : 0,
        contributionWeight: rawWeights[0] / sum,
        detail: track?.radarDetected
          ? `X-TAR3D SNR ${track.snrDb.toFixed(1)} dB`
          : "No radar return / coasting",
        degraded: radDeg,
      },
      {
        sensorId: "C2_SKYMASTER:ACOUSTIC",
        nodeId: "C2_SKYMASTER",
        code: "ACO",
        modality: "ACOUSTIC",
        detected: Boolean(track?.acousticDetected),
        lastUpdateSec: times.ACO >= 0 ? times.ACO : this.simTimeSec,
        confidence: track?.acousticDetected ? (acoDeg ? 0.4 : 0.78) : 0,
        contributionWeight: rawWeights[1] / sum,
        detail: track?.acousticDetected
          ? `Blade harmonic ${(track.acousticHz ?? 145).toFixed(0)} Hz (delay ${(track.acousticDelayS ?? 0).toFixed(2)}s)`
          : "Out of acoustic range",
        degraded: acoDeg,
      },
      {
        sensorId: "ESM_RF_JAMMER:RF",
        nodeId: "ESM_RF_JAMMER",
        code: "RF-0",
        modality: "RF",
        detected: Boolean(track?.rfDetected),
        lastUpdateSec: times["RF-0"] >= 0 ? times["RF-0"] : this.simTimeSec,
        confidence: track?.rfDetected ? (rfDeg ? 0.48 : 0.91) : 0,
        contributionWeight: rawWeights[2] / sum,
        detail: track?.rfDetected
          ? `NODE-03 ESM RF lock (J/S ${track.jsDb.toFixed(1)} dB)`
          : "RF silent (autonomous/fiber-optic)",
        degraded: rfDeg,
      },
      {
        sensorId: "EOIR_HEL_MSU:EOIR",
        nodeId: "EOIR_HEL_MSU",
        code: "EO",
        modality: "EOIR",
        detected: Boolean(track?.eoirDetected),
        lastUpdateSec: times.EO >= 0 ? times.EO : this.simTimeSec,
        confidence: track?.eoirDetected ? (eoDeg ? 0.5 : 0.94) : 0,
        contributionWeight: rawWeights[3] / sum,
        detail: track?.eoirDetected
          ? track.opticalBirdHint
            ? "NODE-02 MSU biological wing-beat ID"
            : "NODE-02 MSU EO/IR gimbal lock"
          : "Beyond optical lock / fog",
        degraded: eoDeg,
      },
    ];
  }
}

