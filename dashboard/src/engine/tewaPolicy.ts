import type { FusedTrack, Vec3 } from "./ekfPredictor";
import type { EffectorAction, NodeId, NodeStatus } from "./schemas";
import { CIVILIAN_HOUSES, getTerrainHeight } from "./terrain";

export interface BatteryNodeState {
  id: NodeId;
  instanceId?: string;
  code: string;
  label: string;
  pos: Vec3;
  hp: number;
  maxHp: number;
  armorKpa: number;
  strategicWeight: number;
  ammo: number;
  maxAmmo: number;
  status: NodeStatus;
}

export interface NodeCpaAssessment {
  nodeId: NodeId;
  nodeCode: string;
  tCpaSeconds: number;
  dCpaMeters: number;
  cascadeScore: number;
}

export interface TrackTewaAssessment {
  trackId: number;
  primaryThreatenedNode: NodeId;
  tCpaSeconds: number;
  dCpaMeters: number;
  cascadeScore: number;
  cascadeRiskSummary: string;
  recommendedEffector: EffectorAction;
  predictedPk: number;
  rangeFromC2M: number;
  speedMps: number;
  perNodeCpa: NodeCpaAssessment[];
}

export function createDefaultBatteryNodes(): Record<NodeId, BatteryNodeState> {
  return {
    RADAR_XTAR3D: {
      id: "RADAR_XTAR3D",
      code: "NODE-01",
      label: "X-TAR3D Search Radar",
      pos: { x: 0, y: getTerrainHeight(0, 0) + 8.5, z: 0 },
      hp: 100,
      maxHp: 100,
      armorKpa: 45,
      strategicWeight: 0.92,
      ammo: 0,
      maxAmmo: 0,
      status: "ONLINE",
    },
    EOIR_HEL_MSU: {
      id: "EOIR_HEL_MSU",
      code: "NODE-02",
      label: "MSU EO/IR + 30 kW HEL + Dazzler",
      pos: { x: -48, y: getTerrainHeight(-48, 36) + 5.0, z: 36 },
      hp: 120,
      maxHp: 120,
      armorKpa: 70,
      strategicWeight: 0.88,
      ammo: 999,
      maxAmmo: 999,
      status: "ONLINE",
    },
    ESM_RF_JAMMER: {
      id: "ESM_RF_JAMMER",
      code: "NODE-03",
      label: "ESM RF DF + Jammer Mast",
      pos: { x: 52, y: getTerrainHeight(52, 32) + 9.0, z: 32 },
      hp: 80,
      maxHp: 80,
      armorKpa: 35,
      strategicWeight: 0.82,
      ammo: 999,
      maxAmmo: 999,
      status: "ONLINE",
    },
    VLS_SKYKNIGHT: {
      id: "VLS_SKYKNIGHT",
      code: "NODE-04",
      label: "SkyKnight VLS Launcher",
      pos: { x: -58, y: getTerrainHeight(-58, -46) + 3.5, z: -46 },
      hp: 150,
      maxHp: 150,
      armorKpa: 95,
      strategicWeight: 0.85,
      ammo: 12,
      maxAmmo: 12,
      status: "ONLINE",
    },
    CIWS_35MM_GUN: {
      id: "CIWS_35MM_GUN",
      code: "NODE-05",
      label: "35 mm AHEAD CIWS Gun",
      pos: { x: 60, y: getTerrainHeight(60, -42) + 4.0, z: -42 },
      hp: 180,
      maxHp: 180,
      armorKpa: 120,
      strategicWeight: 0.80,
      ammo: 240,
      maxAmmo: 240,
      status: "ONLINE",
    },
    C2_SKYMASTER: {
      id: "C2_SKYMASTER",
      code: "NODE-06",
      label: "Skymaster C2 + Acoustic Mesh",
      pos: { x: 0, y: getTerrainHeight(0, -72) + 3.0, z: -72 },
      hp: 250,
      maxHp: 250,
      armorKpa: 160,
      strategicWeight: 1.0,
      ammo: 0,
      maxAmmo: 0,
      status: "ONLINE",
    },
  };
}

export function deriveNodeStatus(hp: number, maxHp: number): NodeStatus {
  if (hp <= 0) return "DESTROYED";
  if (hp < maxHp * 0.5) return "DEGRADED";
  return "ONLINE";
}

export function computeDatalinkLatencyMs(c2Node: BatteryNodeState): number {
  if (c2Node.hp <= 0) return 9999;
  return c2Node.hp < c2Node.maxHp * 0.5 ? 450 : 20;
}

export function distance3D(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function predictClosestApproach(trackPos: Vec3, trackVel: Vec3, nodePos: Vec3) {
  const dx = trackPos.x - nodePos.x;
  const dy = trackPos.y - nodePos.y;
  const dz = trackPos.z - nodePos.z;
  const vSq = trackVel.x ** 2 + trackVel.y ** 2 + trackVel.z ** 2;

  const tCpaSeconds =
    vSq > 1e-4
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
  trackPos?: Vec3;
}): EffectorAction {
  const { rangeM, rfDetected, speedMps, nodes, trackPos } = params;

  const distTo = (nodeId: NodeId) =>
    trackPos ? distance3D(trackPos, nodes[nodeId].pos) : rangeM;

  if (nodes.ESM_RF_JAMMER.hp > 0 && rfDetected && distTo("ESM_RF_JAMMER") <= 6000) {
    return "SOFT_KILL_EW_JAM";
  }
  if (nodes.EOIR_HEL_MSU.hp > 0 && distTo("EOIR_HEL_MSU") <= 3000) {
    return "DIRECTED_ENERGY_HEL";
  }
  if (
    nodes.VLS_SKYKNIGHT.hp > 0 &&
    nodes.VLS_SKYKNIGHT.ammo > 0 &&
    distTo("VLS_SKYKNIGHT") <= 10000 &&
    speedMps >= 25
  ) {
    return "HARD_KILL_VLS_MISSILE";
  }
  if (
    nodes.CIWS_35MM_GUN.hp > 0 &&
    nodes.CIWS_35MM_GUN.ammo >= 12 &&
    distTo("CIWS_35MM_GUN") <= 4000
  ) {
    return "HARD_KILL_35MM_CIWS";
  }
  return "TRACK_AND_MONITOR";
}

export function computePredictedPk(params: {
  effector: EffectorAction;
  trackPos: Vec3;
  speedMps: number;
  uncertaintyRadiusM: number;
  rfDetected: boolean;
  nodes: Record<NodeId, BatteryNodeState>;
}): number {
  const { effector, trackPos, speedMps, uncertaintyRadiusM, rfDetected, nodes } = params;

  if (effector === "TRACK_AND_MONITOR") return 0;

  if (effector === "SOFT_KILL_EW_JAM") {
    if (nodes.ESM_RF_JAMMER.hp <= 0 || !rfDetected) return 0;
    const d = distance3D(trackPos, nodes.ESM_RF_JAMMER.pos);
    if (d > 6000) return 0.05;
    return Number(Math.max(0.45, Math.min(0.96, 0.96 - (d / 6000) * 0.35)).toFixed(2));
  }

  if (effector === "OPTICAL_DAZZLE") {
    if (nodes.EOIR_HEL_MSU.hp <= 0) return 0;
    const d = distance3D(trackPos, nodes.EOIR_HEL_MSU.pos);
    if (d > 1800) return 0.04;
    return Number(Math.max(0.42, Math.min(0.91, 0.91 - (d / 1800) * 0.28)).toFixed(2));
  }

  if (effector === "DIRECTED_ENERGY_HEL") {
    if (nodes.EOIR_HEL_MSU.hp <= 0) return 0;
    const d = distance3D(trackPos, nodes.EOIR_HEL_MSU.pos);
    if (d > 3000) return 0.08;
    const atm = Math.exp(-0.00025 * d);
    const uncPenalty = Math.max(0.65, 1.0 - uncertaintyRadiusM / 250);
    return Number(Math.max(0.35, Math.min(0.95, 0.94 * atm * uncPenalty)).toFixed(2));
  }

  if (effector === "HARD_KILL_VLS_MISSILE") {
    if (nodes.VLS_SKYKNIGHT.hp <= 0 || nodes.VLS_SKYKNIGHT.ammo <= 0) return 0;
    const d = distance3D(trackPos, nodes.VLS_SKYKNIGHT.pos);
    if (d > 10000) return 0.1;
    const uncFactor = Math.exp(-(uncertaintyRadiusM * uncertaintyRadiusM) / (180 * 180));
    const speedPenalty = speedMps > 90 ? 0.92 : 1.0;
    return Number(Math.max(0.25, Math.min(0.94, 0.94 * uncFactor * speedPenalty)).toFixed(2));
  }

  // HARD_KILL_35MM_CIWS
  if (nodes.CIWS_35MM_GUN.hp <= 0 || nodes.CIWS_35MM_GUN.ammo < 12) return 0;
  const d = distance3D(trackPos, nodes.CIWS_35MM_GUN.pos);
  if (d > 4000) return 0.05;
  const uncPenalty = Math.exp(-(uncertaintyRadiusM * uncertaintyRadiusM) / (95 * 95));
  return Number(Math.max(0.2, Math.min(0.91, 0.91 * (1 - d / 6500) * uncPenalty)).toFixed(2));
}

export function describeCascadeImpact(nodeId: NodeId): string {
  switch (nodeId) {
    case "RADAR_XTAR3D":
      return "Loss of X-TAR3D blinds 3D sweeps, forcing active tracks into COASTING with expanding uncertainty spheres.";
    case "EOIR_HEL_MSU":
      return "Loss of MSU blinds optical bird/airframe ID and removes zero-cost 30 kW HEL defense against dark drones.";
    case "ESM_RF_JAMMER":
      return "Loss of ESM eliminates passive RF DF and soft-kill EW jamming, forcing kinetic missile/CIWS burn.";
    case "VLS_SKYKNIGHT":
      return "Loss of SkyKnight VLS removes long-range 10 km APN missile interception envelope.";
    case "CIWS_35MM_GUN":
      return "Loss of 35 mm AHEAD CIWS removes terminal close-in tungsten airburst point defense.";
    case "C2_SKYMASTER":
      return "Damage to Skymaster C2 degrades datalink latency from 20 ms to 450 ms; destruction collapses battery command.";
  }
}

export function evaluateTrackThreatAcrossNodes(
  track: FusedTrack,
  nodes: Record<NodeId, BatteryNodeState>
): TrackTewaAssessment {
  const nodeList = Object.values(nodes);
  const perNodeCpa: NodeCpaAssessment[] = [];

  for (const node of nodeList) {
    if (node.hp <= 0) continue;
    const { tCpaSeconds, dCpaMeters } = predictClosestApproach(track.pos, track.vel, node.pos);
    // Higher score = more critical threat to this specific node
    const proximityWeight = Math.exp(-dCpaMeters / 85);
    const timeUrgency = 1 / Math.max(1.5, tCpaSeconds + 1.5);
    const cascadeScore = node.strategicWeight * proximityWeight * (1 + timeUrgency * 10);
    perNodeCpa.push({
      nodeId: node.id,
      nodeCode: node.code,
      tCpaSeconds,
      dCpaMeters,
      cascadeScore,
    });
  }

  perNodeCpa.sort((a, b) => b.cascadeScore - a.cascadeScore);
  const primary = perNodeCpa[0] ?? {
    nodeId: "C2_SKYMASTER" as NodeId,
    nodeCode: "NODE-06",
    tCpaSeconds: 99,
    dCpaMeters: 999,
    cascadeScore: 0,
  };

  const rangeFromC2M = distance3D(track.pos, nodes.C2_SKYMASTER.pos);
  const speedMps = Math.sqrt(track.vel.x ** 2 + track.vel.y ** 2 + track.vel.z ** 2);

  const recommendedEffector =
    track.opticalBirdHint || track.iffConfirmed
      ? "TRACK_AND_MONITOR"
      : recommendOptimalEffector({
          rangeM: rangeFromC2M,
          rfDetected: track.rfDetected,
          speedMps,
          nodes,
          trackPos: track.pos,
        });

  const predictedPk = computePredictedPk({
    effector: recommendedEffector,
    trackPos: track.pos,
    speedMps,
    uncertaintyRadiusM: track.uncertaintyRadiusM,
    rfDetected: track.rfDetected,
    nodes,
  });

  return {
    trackId: track.id,
    primaryThreatenedNode: primary.nodeId,
    tCpaSeconds: primary.tCpaSeconds,
    dCpaMeters: primary.dCpaMeters,
    cascadeScore: primary.cascadeScore,
    cascadeRiskSummary: describeCascadeImpact(primary.nodeId),
    recommendedEffector,
    predictedPk,
    rangeFromC2M,
    speedMps,
    perNodeCpa,
  };
}

export function checkRoeAuthorization(params: {
  operatorApproved: boolean;
  confirmedHits: number;
  isBiologicalBird: boolean;
  isFriendlyIff?: boolean;
  effectorNodeHp: number;
  ammoRemaining: number;
  collateralHouseId?: number;
}): { authorized: boolean; reason: string } {
  if (!params.operatorApproved) {
    return { authorized: false, reason: "ROE_LOCK: Human operator approval required" };
  }
  if (params.isFriendlyIff) {
    return {
      authorized: false,
      reason: "BLUE_ON_BLUE_VETO: Verified FRIENDLY_IFF ADS-B transponder — weapons hold",
    };
  }
  if (params.confirmedHits < 3) {
    return { authorized: false, reason: "ROE_LOCK: Tentative track (<3 sensor hits)" };
  }
  if (params.isBiologicalBird) {
    return { authorized: false, reason: "ROE_LOCK: Biological/avian signature detected" };
  }
  if (params.collateralHouseId !== undefined && params.collateralHouseId >= 0) {
    return {
      authorized: false,
      reason: `ROE_LOCK: HOUSE-${String(params.collateralHouseId).padStart(2, "0")} in CIWS ballistic backstop — escalate to HEL`,
    };
  }
  if (params.effectorNodeHp <= 0) {
    return { authorized: false, reason: "NODE_OFFLINE: Selected effector node destroyed" };
  }
  if (params.ammoRemaining <= 0) {
    return { authorized: false, reason: "WINCHESTER: Effector ammunition depleted" };
  }
  return { authorized: true, reason: "AUTHORIZED: Cleared to engage" };
}

/**
 * Analytic first-order quadratic ballistic lead point solver for 35 mm AHEAD CIWS (1050 m/s).
 */
export function computeLeadInterceptPoint(
  trackPos: Vec3,
  trackVel: Vec3,
  shooterPos: Vec3,
  muzzleSpeedMps = 1050
): Vec3 {
  const rx = trackPos.x - shooterPos.x;
  const ry = trackPos.y - (shooterPos.y + 3);
  const rz = trackPos.z - shooterPos.z;

  const a =
    trackVel.x * trackVel.x +
    trackVel.y * trackVel.y +
    trackVel.z * trackVel.z -
    muzzleSpeedMps * muzzleSpeedMps;
  const b = 2 * (rx * trackVel.x + ry * trackVel.y + rz * trackVel.z);
  const c = rx * rx + ry * ry + rz * rz;

  let tof = Math.sqrt(c) / muzzleSpeedMps;
  const disc = b * b - 4 * a * c;
  if (Math.abs(a) > 1e-4 && disc >= 0) {
    const t1 = (-b - Math.sqrt(disc)) / (2 * a);
    const t2 = (-b + Math.sqrt(disc)) / (2 * a);
    const valid = [t1, t2].filter((t) => t > 0);
    if (valid.length > 0) tof = Math.min(...valid);
  }

  return {
    x: trackPos.x + trackVel.x * tof,
    y: Math.max(0.5, trackPos.y + trackVel.y * tof),
    z: trackPos.z + trackVel.z * tof,
  };
}

/**
 * Deterministic ray-AABB CIWS ballistic backstop check matching C++ check_ciws_backstop_internal().
 * Returns the colliding civilian house id (0..13) or -1 if the backstop is clear.
 */
export function checkCiwsBackstopTs(
  aimPoint: Vec3,
  ciwsNodePos: Vec3 = {
    x: 60,
    y: getTerrainHeight(60, -42) + 4.0,
    z: -42,
  }
): number {
  const dx = aimPoint.x - ciwsNodePos.x;
  const dy = aimPoint.y - ciwsNodePos.y;
  const dz = aimPoint.z - ciwsNodePos.z;
  const targetDist = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(targetDist) || targetDist < 1.0) return -1;

  const invD = 1.0 / targetDist;
  const dir = [dx * invD, dy * invD, dz * invD] as const;
  const orig = [ciwsNodePos.x, ciwsNodePos.y, ciwsNodePos.z] as const;
  const maxRay = targetDist + 1200.0;

  let hitHouse = -1;
  let bestT = maxRay + 1.0;

  for (const h of CIVILIAN_HOUSES) {
    const pad = 2.5;
    const halfW = h.width * 0.5;
    const halfD = h.depth * 0.5;
    const bmin = [h.x - halfW - pad, h.y, h.z - halfD - pad] as const;
    const bmax = [h.x + halfW + pad, h.y + h.height + pad, h.z + halfD + pad] as const;

    let tmin = 0.0;
    let tmax = maxRay;
    let hit = true;

    for (let a = 0; a < 3; a++) {
      if (Math.abs(dir[a]) < 1e-8) {
        if (orig[a] < bmin[a] || orig[a] > bmax[a]) {
          hit = false;
          break;
        }
      } else {
        const inv = 1.0 / dir[a];
        let t1 = (bmin[a] - orig[a]) * inv;
        let t2 = (bmax[a] - orig[a]) * inv;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) {
          hit = false;
          break;
        }
      }
    }

    if (hit && tmin >= 20.0 && tmin < bestT) {
      bestT = tmin;
      hitHouse = h.id;
    }
  }

  return hitHouse;
}

