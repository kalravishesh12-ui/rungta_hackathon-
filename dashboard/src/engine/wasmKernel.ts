import type { Vec3 } from "./ekfPredictor";
import type { EffectorAction, NodeId, NodeStatus } from "./schemas";
import type { TimeOfDay } from "./terrain";
import {
  type BatteryNodeState,
  createDefaultBatteryNodes,
  deriveNodeStatus,
} from "./tewaPolicy";

export const MAX_TARGETS = 64;
export const NUM_NODES = 6;
export const MAX_NODE_INSTANCES = 16;
export const MAX_INTERCEPTORS = 8;

const OBS_STRIDE = 24;
const PRED_STRIDE = 24;
const TRUTH_STRIDE = 12;
const NODE_STRIDE = 9;
const INTERCEPTOR_STRIDE = 10;
const EVENT_STRIDE = 8;

export const EXPORT_PARTICLES_PER_TRACK = 256;
const PARTICLE_TRACK_STRIDE = 6 + EXPORT_PARTICLES_PER_TRACK * 4;
const CONFORMAL_HEADER = 4;
const CONFORMAL_STRIDE = 12;
const MCTS_HEADER = 24;
const MCTS_TRACK_STRIDE = 40;
const SHADOW_HEADER = 8;
const SHADOW_TRACK_STRIDE = 32;

const MCTS_ACTION_TO_EFFECTOR: EffectorAction[] = [
  "SOFT_KILL_EW_JAM",
  "DIRECTED_ENERGY_HEL",
  "HARD_KILL_VLS_MISSILE",
  "HARD_KILL_35MM_CIWS",
  "TRACK_AND_MONITOR",
  "OPTICAL_DAZZLE",
];

export const NODE_INDEX_TO_ID: NodeId[] = [
  "RADAR_XTAR3D",
  "EOIR_HEL_MSU",
  "ESM_RF_JAMMER",
  "VLS_SKYKNIGHT",
  "CIWS_35MM_GUN",
  "C2_SKYMASTER",
];

export type FlightMode = 0 | 1 | 3; // 0=CRUISE, 1=EVASIVE_TURN, 3=TERMINAL_DIVE

export interface RawTargetObservation {
  targetIndex: number;
  detMask: number;
  radarDet: boolean;
  radarRangeM: number;
  radarAzRad: number;
  radarElRad: number;
  radarVrMps: number;
  snrDb: number;
  rfDet: boolean;
  rfRangeCoarseM: number;
  rfAzRad: number;
  rfElRad: number;
  jsDb: number;
  eoirDet: boolean;
  eoirRangeM: number;
  eoirAzRad: number;
  eoirElRad: number;
  opticalBirdHint: boolean;
  iffConfirmed: boolean;
  acousticDet: boolean;
  acousticHz: number;
  acousticDelayS: number;
  dazzled: boolean;
  laserEnergyNorm: number;
  jamProgressNorm: number;
  targetStatusObs: number;
}

export interface PredictiveTrackSnapshot {
  idx: number;
  estPos: Vec3;
  estVel: Vec3;
  estAcc: Vec3;
  posSigmaM: number;
  maneuverProbability: number;
  flightMode: FlightMode;
  predictedPath5s: Vec3;
  predictedPath10s: Vec3;
  predictedPath15s: Vec3;
  uncertaintyRadius15sM: number;
  predictedInterceptPk: number;
}

export interface BatteryCounterfactualForecast {
  unmitigatedCoverageLossPct: number;
  earliestBreachSeconds: number;
  predictedBreachNodeId: NodeId | null;
  breachProbability: number;
  terrainMaskEtaSeconds: number;
  collateralHouseId: number;
  recommendedEngageWindowS: [number, number];
}

export interface TruthTargetSnapshot {
  idx: number;
  active: boolean;
  pos: Vec3;
  vel: Vec3;
  status: number; // 0=ACTIVE, 1=JAMMED, 2=DESTROYED
  signatureClass?: 0 | 1 | 2;
  rcsM2?: number;
  rfWatts?: number;
  warheadKg?: number;
}

export interface PilotFlightInput {
  throttle: number;
  turn: number;
  climb: number;
}

export interface InterceptorSnapshot {
  idx: number;
  active: boolean;
  targetIdx: number;
  pos: Vec3;
  vel: Vec3;
  seekerLocked: boolean;
  speedMps: number;
}

export interface KernelEvent {
  type: 1 | 2 | 3 | 4 | 5;
  targetIdx: number;
  nodeIdx: number;
  pos: Vec3;
  value1: number;
  value2: number;
}

export interface ParticleCloudSnapshot {
  idx: number;
  nEff: number;
  ghostPos: Vec3;
  particleSigmaM: number;
  /** Packed quads [x, y, z, weight] * EXPORT_PARTICLES_PER_TRACK */
  points: Float32Array;
}

export interface TrackConformalSnapshot {
  alphaT: number;
  q5sM: number;
  q10sM: number;
  q15sM: number;
  lastScoreM: number;
  cusumStat: number;
  regimeChanged: boolean;
  empiricalCoverage: number;
}

export interface ConformalStatusSnapshot {
  targetCoverage: number;
  liveEmpiricalCoverage: number;
  globalAlphaT: number;
  cusumAlertActive: boolean;
  perTrack: Record<number, TrackConformalSnapshot>;
}

export interface TrackMctsPlan {
  bayesianGoalProbs: number[];
  inferredGoalNodeId: NodeId;
  bestAction: EffectorAction;
  qValue: number;
  redGhostPath: Vec3[];
  cyanGhostPath: Vec3[];
}

export interface MctsDecisionBranch {
  action: EffectorAction;
  expectedReward: number;
  predictedBreaches: number;
  recommendedTargetId: number;
}

export interface MctsPlanSnapshot {
  bestPlanSurvivalPct: number;
  doNothingSurvivalPct: number;
  survivalDeltaPct: number;
  rolloutsExecuted: number;
  computeMs: number;
  nodeThreatPressures: number[];
  topBranches: MctsDecisionBranch[];
  perTrack: Record<number, TrackMctsPlan>;
}

export interface ShadowTrackPlan {
  bestAction: EffectorAction;
  redGhostPath: Vec3[];
  cyanGhostPath: Vec3[];
}

export interface ShadowWhatIfSnapshot {
  active: boolean;
  bestPlanSurvivalPct: number;
  doNothingSurvivalPct: number;
  survivalDeltaPct: number;
  computeMs: number;
  fogApplied: number;
  vlsAmmoApplied: number;
  disabledMask: number;
  perTrack: Record<number, ShadowTrackPlan>;
}

export interface EmscriptenShieldModule {
  HEAPF64: Float64Array;
  _init_kernel(seed: bigint | number): void;
  _set_environment(timeOfDay: number, fogDensity: number): void;
  _set_environment_ex(
    timeOfDay: number,
    fogDensity: number,
    humidityPct: number
  ): void;
  _set_wind(windVx: number, windVz: number): void;
  _start_piloting(targetIdx: number): number;
  _set_pilot_input(throttle: number, turn: number, climb: number): void;
  _stop_piloting(): void;
  _activate_dazzle(targetIdx: number): number;
  _set_selected_track(targetIdx: number): void;
  _set_node_health(nodeIdx: number, hp: number): void;
  _set_node_state(nodeIdx: number, hp: number, ammo: number): void;
  _set_node_instance(slot: number, kind: number, x: number, z: number, active: number, hp: number, ammo: number): void;
  _run_mcts_plan(): void;
  _run_shadow_whatif(
    disabledMask: number,
    fogOverride: number,
    windSpeedMps: number,
    ammoOverrideVls: number,
    roeHouseWeight: number
  ): void;
  _spawn_truth_target(
    idx: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    rcsM2: number,
    rfWatts: number,
    warheadKg: number
  ): void;
  _spawn_truth_target_ex(
    idx: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    rcsM2: number,
    rfWatts: number,
    warheadKg: number,
    targetNodeIdx: number,
    signatureClass: number
  ): void;
  _destroy_truth_target(idx: number): void;
  _remove_truth_target(idx: number): void;
  _launch_interceptor(targetIdx: number): number;
  _fire_ciws_burst(
    targetIdx: number,
    aimX: number,
    aimY: number,
    aimZ: number
  ): number;
  _step_simulation(
    dt: number,
    radarOnline: number,
    esmOnline: number,
    jammerActive: number,
    jammerPowerW: number,
    laserActive: number,
    laserTargetIdx: number,
    laserPowerW: number
  ): void;
  _step_sensors_and_truth(
    dt: number,
    radarOnline: number,
    esmOnline: number,
    jammerActive: number,
    jammerPowerW: number,
    laserActive: number,
    laserTargetIdx: number,
    laserPowerW: number
  ): void;
  _get_terrain_height(x: number, z: number): number;
  _is_los_occluded(
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number
  ): number;
  _check_ciws_backstop(tx: number, ty: number, tz: number): number;
  _compute_apn_command(
    mx: number,
    my: number,
    mz: number,
    mvx: number,
    mvy: number,
    mvz: number,
    tx: number,
    ty: number,
    tz: number,
    tvx: number,
    tvy: number,
    tvz: number,
    tax: number,
    tay: number,
    taz: number,
    navGain: number,
    lethalRadius: number
  ): void;
  _compute_blast_damage(
    detX: number,
    detY: number,
    detZ: number,
    nodeX: number,
    nodeY: number,
    nodeZ: number,
    warheadKg: number,
    armorKpa: number
  ): number;
  _clear_events(): void;
  _get_event_count(): number;
  _get_obs_ptr(): number;
  _get_pred_ptr(): number;
  _get_particles_ptr(): number;
  _get_conformal_ptr(): number;
  _get_mcts_ptr(): number;
  _get_shadow_ptr(): number;
  _get_truth_ptr(): number;
  _get_node_ptr(): number;
  _get_house_ptr(): number;
  _get_interceptor_ptr(): number;
  _get_event_ptr(): number;
  _get_battery_forecast_ptr(): number;
  _get_guidance_ptr(): number;
}

export async function loadShieldKernel(): Promise<ShieldKernelBridge> {
  const modFactory = (await import("@/wasm/shield_kernel.js")).default as (
    opts?: Record<string, unknown>
  ) => Promise<EmscriptenShieldModule>;
  const wasmMod = await modFactory();
  return new ShieldKernelBridge(wasmMod);
}

export class ShieldKernelBridge {
  private mod: EmscriptenShieldModule;
  private pilotedTargetIdx: number | null = null;
  private windVx = 3.5;
  private windVz = 1.8;
  private obsOffset: number;
  private predOffset: number;
  private particlesOffset: number;
  private conformalOffset: number;
  private mctsOffset: number;
  private shadowOffset: number;
  private truthOffset: number;
  private nodeOffset: number;
  private interceptorOffset: number;
  private eventOffset: number;
  private forecastOffset: number;
  private guidanceOffset: number;

  constructor(mod: EmscriptenShieldModule) {
    this.mod = mod;
    this.obsOffset = mod._get_obs_ptr() >> 3;
    this.predOffset = mod._get_pred_ptr() >> 3;
    this.particlesOffset = mod._get_particles_ptr() >> 3;
    this.conformalOffset = mod._get_conformal_ptr() >> 3;
    this.mctsOffset = mod._get_mcts_ptr() >> 3;
    this.shadowOffset = mod._get_shadow_ptr() >> 3;
    this.truthOffset = mod._get_truth_ptr() >> 3;
    this.nodeOffset = mod._get_node_ptr() >> 3;
    this.interceptorOffset = mod._get_interceptor_ptr() >> 3;
    this.eventOffset = mod._get_event_ptr() >> 3;
    this.forecastOffset = mod._get_battery_forecast_ptr() >> 3;
    this.guidanceOffset = mod._get_guidance_ptr() >> 3;
  }

  initKernel(seed: number): void {
    this.mod._init_kernel(BigInt(seed));
    this.pilotedTargetIdx = null;
    this.windVx = 3.5;
    this.windVz = 1.8;
  }

  setEnvironment(timeOfDay: TimeOfDay, fogDensity: number, humidityPct = 55): void {
    this.mod._set_environment_ex(timeOfDay, fogDensity, humidityPct);
  }

  setWind(windVx: number, windVz: number): void {
    this.mod._set_wind(windVx, windVz);
    this.windVx = windVx;
    this.windVz = windVz;
  }

  getWind(): Vec3 {
    return { x: this.windVx, y: 0, z: this.windVz };
  }

  startPiloting(targetIdx: number): boolean {
    if (this.mod._start_piloting(targetIdx) !== 1) return false;
    this.pilotedTargetIdx = targetIdx;
    return true;
  }

  setPilotInput(input: PilotFlightInput): void {
    if (this.pilotedTargetIdx === null) return;
    const clampAxis = (value: number) =>
      Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
    this.mod._set_pilot_input(
      clampAxis(input.throttle),
      clampAxis(input.turn),
      clampAxis(input.climb)
    );
  }

  stopPiloting(): void {
    this.mod._stop_piloting();
    this.pilotedTargetIdx = null;
  }

  getPilotedTargetId(): number | null {
    return this.pilotedTargetIdx;
  }

  activateDazzle(targetIdx: number): boolean {
    return this.mod._activate_dazzle(targetIdx) === 1;
  }

  runMctsPlan(): void {
    this.mod._run_mcts_plan();
  }

  runShadowWhatIf(params: {
    disabledNodeMask: number;
    fogOverride: number;
    windSpeedMps: number;
    ammoOverrideVls: number;
    roeHouseWeight?: number;
  }): ShadowWhatIfSnapshot {
    this.mod._run_shadow_whatif(
      params.disabledNodeMask,
      params.fogOverride,
      params.windSpeedMps,
      params.ammoOverrideVls,
      params.roeHouseWeight ?? 1.0
    );
    return this.readShadowWhatIf();
  }

  setSelectedTrack(targetIdx: number): void {
    this.mod._set_selected_track(targetIdx);
  }

  setNodeHealth(nodeIdx: number, hp: number): void {
    this.mod._set_node_health(nodeIdx, hp);
  }

  setNodeState(nodeIdx: number, hp: number, ammo = -1): void {
    this.mod._set_node_state(nodeIdx, hp, ammo);
  }

  setNodeInstance(slot: number, kind: number, pos: Vec3 | null, hp = -1, ammo = -1): void {
    this.mod._set_node_instance(slot, kind, pos?.x ?? 0, pos?.z ?? 0, pos ? 1 : 0, hp, ammo);
  }

  getTerrainHeight(x: number, z: number): number {
    return this.mod._get_terrain_height(x, z);
  }

  isLosOccluded(a: Vec3, b: Vec3): boolean {
    return this.mod._is_los_occluded(a.x, a.y, a.z, b.x, b.y, b.z) === 1;
  }

  checkCiwsBackstop(targetPos: Vec3): number {
    return this.mod._check_ciws_backstop(targetPos.x, targetPos.y, targetPos.z);
  }

  spawnTruthTarget(
    idx: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    rcsM2: number,
    rfWatts: number,
    warheadKg: number
  ): void {
    this.mod._spawn_truth_target(
      idx,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      rcsM2,
      rfWatts,
      warheadKg
    );
  }

  spawnTruthTargetEx(
    idx: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    rcsM2: number,
    rfWatts: number,
    warheadKg: number,
    targetNodeIdx: number,
    signatureClass: 0 | 1 | 2
  ): void {
    this.mod._spawn_truth_target_ex(
      idx,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      rcsM2,
      rfWatts,
      warheadKg,
      targetNodeIdx,
      signatureClass
    );
  }

  destroyTruthTarget(idx: number): void {
    this.mod._destroy_truth_target(idx);
  }

  removeTruthTarget(idx: number): void {
    this.mod._remove_truth_target(idx);
  }

  launchInterceptor(targetIdx: number): number {
    return this.mod._launch_interceptor(targetIdx);
  }

  launchVlsInterceptor(targetIdx: number): number {
    return this.launchInterceptor(targetIdx);
  }

  fireCiwsBurst(targetIdx: number, aimPoint: Vec3): boolean {
    return (
      this.mod._fire_ciws_burst(
        targetIdx,
        aimPoint.x,
        aimPoint.y,
        aimPoint.z
      ) === 1
    );
  }

  stepSensorsAndTruth(params: {
    dt: number;
    radarOnline: boolean;
    esmOnline: boolean;
    jammerActive: boolean;
    jammerPowerW: number;
    laserActive: boolean;
    laserTargetIdx: number;
    laserPowerW: number;
  }): void {
    this.mod._step_simulation(
      params.dt,
      params.radarOnline ? 1 : 0,
      params.esmOnline ? 1 : 0,
      params.jammerActive ? 1 : 0,
      params.jammerPowerW,
      params.laserActive ? 1 : 0,
      params.laserTargetIdx,
      params.laserPowerW
    );
  }

  computeApnCommand(
    missilePos: Vec3,
    missileVel: Vec3,
    targetPos: Vec3,
    targetVel: Vec3,
    targetAcc: Vec3,
    navGain = 4.0,
    lethalRadius = 12.0
  ) {
    this.mod._compute_apn_command(
      missilePos.x,
      missilePos.y,
      missilePos.z,
      missileVel.x,
      missileVel.y,
      missileVel.z,
      targetPos.x,
      targetPos.y,
      targetPos.z,
      targetVel.x,
      targetVel.y,
      targetVel.z,
      targetAcc.x,
      targetAcc.y,
      targetAcc.z,
      navGain,
      lethalRadius
    );
    const heap = this.mod.HEAPF64;
    const o = this.guidanceOffset;
    return {
      ax: heap[o + 0],
      ay: heap[o + 1],
      az: heap[o + 2],
      closingVel: heap[o + 3],
      pkEstimate: heap[o + 4],
    };
  }

  computeBlastDamage(
    detPos: Vec3,
    nodePos: Vec3,
    warheadKg: number,
    armorKpa: number
  ): number {
    return this.mod._compute_blast_damage(
      detPos.x,
      detPos.y,
      detPos.z,
      nodePos.x,
      nodePos.y,
      nodePos.z,
      warheadKg,
      armorKpa
    );
  }

  readObservations(): RawTargetObservation[] {
    const heap = this.mod.HEAPF64;
    const out: RawTargetObservation[] = [];
    for (let i = 0; i < MAX_TARGETS; i++) {
      const b = this.obsOffset + i * OBS_STRIDE;
      const detMask = heap[b + 0];
      const statusObs = heap[b + 19];
      const radarDet = heap[b + 1] > 0.5;
      const rfDet = heap[b + 7] > 0.5;
      const eoirDet = heap[b + 12] > 0.5;

      if (
        detMask === 0 &&
        statusObs === 0 &&
        heap[b + 6] === 0 &&
        heap[b + 17] === 0
      ) {
        continue;
      }

      out.push({
        targetIndex: i,
        detMask,
        radarDet,
        radarRangeM: heap[b + 2],
        radarAzRad: heap[b + 3],
        radarElRad: heap[b + 4],
        radarVrMps: heap[b + 5],
        snrDb: heap[b + 6],
        rfDet,
        rfRangeCoarseM: heap[b + 8],
        rfAzRad: heap[b + 9],
        rfElRad: heap[b + 10],
        jsDb: heap[b + 11],
        eoirDet,
        eoirRangeM: heap[b + 13],
        eoirAzRad: heap[b + 14],
        eoirElRad: heap[b + 15],
        opticalBirdHint: heap[b + 16] > 0.5,
        iffConfirmed: (Math.round(detMask) & 8) !== 0,
        acousticDet: (Math.round(detMask) & 16) !== 0 || heap[b + 20] > 0.5,
        acousticHz: heap[b + 21],
        acousticDelayS: heap[b + 22],
        dazzled: heap[b + 23] > 0.5,
        laserEnergyNorm: heap[b + 17],
        jamProgressNorm: heap[b + 18],
        targetStatusObs: statusObs,
      });
    }
    return out;
  }

  readPredictions(): PredictiveTrackSnapshot[] {
    const heap = this.mod.HEAPF64;
    const list: PredictiveTrackSnapshot[] = [];
    for (let i = 0; i < MAX_TARGETS; i++) {
      const b = this.predOffset + i * PRED_STRIDE;
      if (heap[b + 0] < 0.5) continue;
      list.push({
        idx: i,
        estPos: { x: heap[b + 1], y: heap[b + 2], z: heap[b + 3] },
        estVel: { x: heap[b + 4], y: heap[b + 5], z: heap[b + 6] },
        estAcc: { x: heap[b + 7], y: heap[b + 8], z: heap[b + 9] },
        posSigmaM: heap[b + 10],
        maneuverProbability: heap[b + 11],
        flightMode: Math.round(heap[b + 12]) as FlightMode,
        predictedPath5s: { x: heap[b + 13], y: heap[b + 14], z: heap[b + 15] },
        predictedPath10s: { x: heap[b + 16], y: heap[b + 17], z: heap[b + 18] },
        predictedPath15s: { x: heap[b + 19], y: heap[b + 20], z: heap[b + 21] },
        uncertaintyRadius15sM: heap[b + 22],
        predictedInterceptPk: heap[b + 23],
      });
    }
    return list;
  }

  readBatteryForecast(): BatteryCounterfactualForecast {
    const heap = this.mod.HEAPF64;
    const f = this.forecastOffset;
    const nodeIdx = Math.round(heap[f + 2]);
    return {
      unmitigatedCoverageLossPct: heap[f + 0],
      earliestBreachSeconds: heap[f + 1],
      predictedBreachNodeId:
        nodeIdx >= 0 && nodeIdx < NUM_NODES ? NODE_INDEX_TO_ID[nodeIdx] : null,
      breachProbability: heap[f + 3],
      terrainMaskEtaSeconds: heap[f + 4],
      collateralHouseId: Math.round(heap[f + 5]),
      recommendedEngageWindowS: [heap[f + 6], heap[f + 7]],
    };
  }

  readGroundTruthBda(): TruthTargetSnapshot[] {
    const heap = this.mod.HEAPF64;
    const out: TruthTargetSnapshot[] = [];
    for (let i = 0; i < MAX_TARGETS; i++) {
      const b = this.truthOffset + i * TRUTH_STRIDE;
      if (heap[b + 0] < 0.5) continue;
      out.push({
        idx: i,
        active: true,
        pos: { x: heap[b + 1], y: heap[b + 2], z: heap[b + 3] },
        vel: { x: heap[b + 4], y: heap[b + 5], z: heap[b + 6] },
        status: heap[b + 7],
        signatureClass: Math.round(heap[b + 8]) as 0 | 1 | 2,
        rcsM2: heap[b + 9],
        rfWatts: heap[b + 10],
        warheadKg: heap[b + 11],
      });
    }
    return out;
  }

  readNodeStates(): Record<NodeId, BatteryNodeState> {
    const heap = this.mod.HEAPF64;
    const base = createDefaultBatteryNodes();
    for (let k = 0; k < NUM_NODES; k++) {
      const id = NODE_INDEX_TO_ID[k];
      const o = this.nodeOffset + k * NODE_STRIDE;
      const hp = heap[o + 0];
      const maxHp = heap[o + 1];
      const ammo = Math.round(heap[o + 5]);
      const status: NodeStatus = deriveNodeStatus(hp, maxHp);
      base[id] = {
        ...base[id],
        hp,
        maxHp,
        ammo,
        status,
      };
    }
    return base;
  }

  readExtraNodeStates(): BatteryNodeState[] {
    const heap = this.mod.HEAPF64;
    const defaults = createDefaultBatteryNodes();
    const nodes: BatteryNodeState[] = [];
    for (let slot = NUM_NODES; slot < MAX_NODE_INSTANCES; slot++) {
      const o = this.nodeOffset + slot * NODE_STRIDE;
      if (heap[o + 7] < 0.5) continue;
      const kind = NODE_INDEX_TO_ID[Math.round(heap[o + 6])];
      if (!kind) continue;
      const base = defaults[kind];
      const hp = heap[o + 0];
      const maxHp = heap[o + 1];
      const instance = slot - NUM_NODES + 2;
      nodes.push({
        ...base,
        instanceId: `${kind}#${instance}`,
        code: `${base.code}-${instance}`,
        label: `${base.label} ${instance}`,
        pos: { x: heap[o + 3], y: heap[o + 8], z: heap[o + 4] },
        hp,
        maxHp,
        armorKpa: heap[o + 2],
        ammo: Math.round(heap[o + 5]),
        status: deriveNodeStatus(hp, maxHp),
      });
    }
    return nodes;
  }

  readInterceptors(): InterceptorSnapshot[] {
    const heap = this.mod.HEAPF64;
    const list: InterceptorSnapshot[] = [];
    for (let m = 0; m < MAX_INTERCEPTORS; m++) {
      const o = this.interceptorOffset + m * INTERCEPTOR_STRIDE;
      if (heap[o + 0] < 0.5) continue;
      list.push({
        idx: m,
        active: true,
        targetIdx: Math.round(heap[o + 1]),
        pos: { x: heap[o + 2], y: heap[o + 3], z: heap[o + 4] },
        vel: { x: heap[o + 5], y: heap[o + 6], z: heap[o + 7] },
        seekerLocked: heap[o + 8] > 0.5,
        speedMps: heap[o + 9],
      });
    }
    return list;
  }

  consumeEvents(): KernelEvent[] {
    const count = this.mod._get_event_count();
    if (count <= 0) return [];
    const heap = this.mod.HEAPF64;
    const events: KernelEvent[] = [];
    for (let e = 0; e < count; e++) {
      const o = this.eventOffset + e * EVENT_STRIDE;
      events.push({
        type: Math.round(heap[o + 0]) as KernelEvent["type"],
        targetIdx: Math.round(heap[o + 1]),
        nodeIdx: Math.round(heap[o + 2]),
        pos: { x: heap[o + 3], y: heap[o + 4], z: heap[o + 5] },
        value1: heap[o + 6],
        value2: heap[o + 7],
      });
    }
    this.mod._clear_events();
    return events;
  }

  readParticles(): ParticleCloudSnapshot[] {
    const heap = this.mod.HEAPF64;
    const list: ParticleCloudSnapshot[] = [];
    for (let i = 0; i < MAX_TARGETS; i++) {
      const bp = this.particlesOffset + i * PARTICLE_TRACK_STRIDE;
      if (heap[bp + 0] < 0.5) continue;
      const points = new Float32Array(EXPORT_PARTICLES_PER_TRACK * 4);
      for (let s = 0; s < EXPORT_PARTICLES_PER_TRACK; s++) {
        const sp = bp + 6 + s * 4;
        const dst = s * 4;
        points[dst + 0] = heap[sp + 0];
        points[dst + 1] = heap[sp + 1];
        points[dst + 2] = heap[sp + 2];
        points[dst + 3] = heap[sp + 3];
      }
      list.push({
        idx: i,
        nEff: heap[bp + 1],
        ghostPos: { x: heap[bp + 2], y: heap[bp + 3], z: heap[bp + 4] },
        particleSigmaM: heap[bp + 5],
        points,
      });
    }
    return list;
  }

  readConformal(): ConformalStatusSnapshot {
    const heap = this.mod.HEAPF64;
    const h = this.conformalOffset;
    const perTrack: Record<number, TrackConformalSnapshot> = {};
    for (let i = 0; i < MAX_TARGETS; i++) {
      const bc = h + CONFORMAL_HEADER + i * CONFORMAL_STRIDE;
      if (heap[bc + 0] < 0.5) continue;
      perTrack[i] = {
        alphaT: heap[bc + 1],
        q5sM: heap[bc + 2],
        q10sM: heap[bc + 3],
        q15sM: heap[bc + 4],
        lastScoreM: heap[bc + 5],
        cusumStat: heap[bc + 6],
        regimeChanged: heap[bc + 7] > 0.5,
        empiricalCoverage: heap[bc + 8],
      };
    }
    return {
      targetCoverage: heap[h + 0] || 0.9,
      liveEmpiricalCoverage: heap[h + 1] || 0.9,
      globalAlphaT: heap[h + 2] || 0.1,
      cusumAlertActive: heap[h + 3] > 0.5,
      perTrack,
    };
  }

  readMctsPlan(): MctsPlanSnapshot {
    const heap = this.mod.HEAPF64;
    const h = this.mctsOffset;
    const nodeThreatPressures: number[] = [];
    for (let k = 0; k < NUM_NODES; k++) nodeThreatPressures.push(heap[h + 5 + k]);

    const topBranches: MctsDecisionBranch[] = [];
    for (let b = 0; b < 3; b++) {
      const actIdx = Math.max(0, Math.min(5, Math.round(heap[h + 12 + b * 4 + 0])));
      topBranches.push({
        action: MCTS_ACTION_TO_EFFECTOR[actIdx],
        expectedReward: heap[h + 12 + b * 4 + 1],
        predictedBreaches: heap[h + 12 + b * 4 + 2],
        recommendedTargetId: Math.round(heap[h + 12 + b * 4 + 3]),
      });
    }

    const perTrack: Record<number, TrackMctsPlan> = {};
    for (let i = 0; i < MAX_TARGETS; i++) {
      const bm = h + MCTS_HEADER + i * MCTS_TRACK_STRIDE;
      if (heap[bm + 0] < 0.5) continue;
      const bayesianGoalProbs: number[] = [];
      for (let k = 0; k < NUM_NODES; k++) bayesianGoalProbs.push(heap[bm + 1 + k]);
      const goalIdx = Math.max(0, Math.min(5, Math.round(heap[bm + 7])));
      const actIdx = Math.max(0, Math.min(5, Math.round(heap[bm + 8])));

      const redGhostPath: Vec3[] = [];
      const cyanGhostPath: Vec3[] = [];
      for (let p = 0; p < 5; p++) {
        redGhostPath.push({
          x: heap[bm + 10 + p * 3 + 0],
          y: heap[bm + 10 + p * 3 + 1],
          z: heap[bm + 10 + p * 3 + 2],
        });
        cyanGhostPath.push({
          x: heap[bm + 25 + p * 3 + 0],
          y: heap[bm + 25 + p * 3 + 1],
          z: heap[bm + 25 + p * 3 + 2],
        });
      }

      perTrack[i] = {
        bayesianGoalProbs,
        inferredGoalNodeId: NODE_INDEX_TO_ID[goalIdx],
        bestAction: MCTS_ACTION_TO_EFFECTOR[actIdx],
        qValue: heap[bm + 9],
        redGhostPath,
        cyanGhostPath,
      };
    }

    return {
      bestPlanSurvivalPct: heap[h + 0],
      doNothingSurvivalPct: heap[h + 1],
      survivalDeltaPct: heap[h + 2],
      rolloutsExecuted: Math.round(heap[h + 3]),
      computeMs: heap[h + 4],
      nodeThreatPressures,
      topBranches,
      perTrack,
    };
  }

  readShadowWhatIf(): ShadowWhatIfSnapshot {
    const heap = this.mod.HEAPF64;
    const h = this.shadowOffset;
    const perTrack: Record<number, ShadowTrackPlan> = {};
    for (let i = 0; i < MAX_TARGETS; i++) {
      const bs = h + SHADOW_HEADER + i * SHADOW_TRACK_STRIDE;
      if (heap[bs + 0] < 0.5) continue;
      const actIdx = Math.max(0, Math.min(5, Math.round(heap[bs + 1])));
      const redGhostPath: Vec3[] = [];
      const cyanGhostPath: Vec3[] = [];
      for (let p = 0; p < 5; p++) {
        redGhostPath.push({
          x: heap[bs + 2 + p * 3 + 0],
          y: heap[bs + 2 + p * 3 + 1],
          z: heap[bs + 2 + p * 3 + 2],
        });
        cyanGhostPath.push({
          x: heap[bs + 17 + p * 3 + 0],
          y: heap[bs + 17 + p * 3 + 1],
          z: heap[bs + 17 + p * 3 + 2],
        });
      }
      perTrack[i] = {
        bestAction: MCTS_ACTION_TO_EFFECTOR[actIdx],
        redGhostPath,
        cyanGhostPath,
      };
    }
    return {
      active: heap[h + 0] > 0.5,
      bestPlanSurvivalPct: heap[h + 1],
      doNothingSurvivalPct: heap[h + 2],
      survivalDeltaPct: heap[h + 3],
      computeMs: heap[h + 4],
      fogApplied: heap[h + 5],
      vlsAmmoApplied: Math.round(heap[h + 6]),
      disabledMask: Math.round(heap[h + 7]),
      perTrack,
    };
  }
}
