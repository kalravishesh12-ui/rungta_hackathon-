import type { NodeId } from "./schemas";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SensorChannelObservation {
  sensorNodeId: Exclude<NodeId, "VLS_SKYKNIGHT" | "CIWS_35MM_GUN" | "C2_SKYMASTER">;
  sensorOrigin: Vec3;
  rangeM: number;
  azimuthRad: number;
  elevationRad: number;
  radialVelMps?: number;
  snrDb: number;
  hasLaserRangefinder?: boolean;
}

export interface MultiSensorTargetObservation {
  targetIndex: number;
  dt: number;
  radar?: SensorChannelObservation | null;
  rf?: SensorChannelObservation | null;
  eoir?: SensorChannelObservation | null;
  opticalBirdHint?: boolean;
  jsDb?: number;
  laserEnergyNorm?: number;
  jamProgressNorm?: number;
  targetStatusObs?: number; // 0=ACTIVE, 1=JAMMED_FAILSAFE, 2=DESTROYED
}

export interface LegacySingleObservation {
  targetIndex: number;
  detected: boolean;
  rangeM: number;
  azimuthRad: number;
  elevationRad: number;
  snrDb: number;
  rfDetected: boolean;
  dt: number;
}

export interface FusedTrack {
  id: number;
  pos: Vec3;
  vel: Vec3;
  acc: Vec3;
  /** Row-major 6x6 covariance matrix P for [x, y, z, vx, vy, vz] */
  covariance: number[];
  /** RMS 1-sigma 3D position uncertainty radius (meters) */
  uncertaintyRadiusM: number;
  /** Projected 3-sigma uncertainty cone radius at t + 15s (meters) */
  uncertaintyRadius15sM?: number;
  /** Normalized Innovation Squared (NIS) maneuver score 0.0..1.0 */
  maneuverProbability?: number;
  /** Inferred kinematic intent: 0=CRUISE, 1=EVASIVE_TURN, 3=TERMINAL_DIVE */
  flightMode?: 0 | 1 | 3;
  predictedPath5s?: Vec3;
  predictedPath10s?: Vec3;
  predictedPath15s?: Vec3;
  predictedInterceptPk?: number;
  confirmedHits: number;
  status: "TENTATIVE" | "CONFIRMED" | "COASTING";
  snrDb: number;
  rfDetected: boolean;
  eoirDetected: boolean;
  radarDetected: boolean;
  acousticDetected?: boolean;
  acousticHz?: number;
  acousticDelayS?: number;
  dazzled?: boolean;
  opticalBirdHint: boolean;
  iffConfirmed?: boolean;
  jsDb: number;
  laserEnergyNorm: number;
  jamProgressNorm: number;
  targetStatusObs: number;
  lastMahalanobisSq: number;
  lastUpdateAgeSec: number;
  predictedPath: Vec3[];
}

export const SENSOR_ORIGINS: Record<
  "RADAR_XTAR3D" | "EOIR_HEL_MSU" | "ESM_RF_JAMMER",
  Vec3
> = {
  RADAR_XTAR3D: { x: -180, y: 5, z: 120 },
  EOIR_HEL_MSU: { x: 110, y: 2.5, z: 90 },
  ESM_RF_JAMMER: { x: -90, y: 4, z: -160 },
};

const C_LIGHT = 299792458.0;
const RADAR_BW = 1.0e6;

function createIdentity(n: number): number[] {
  const m = new Array<number>(n * n).fill(0);
  for (let i = 0; i < n; i++) m[i * n + i] = 1;
  return m;
}

function matMul(A: number[], B: number[], rowsA: number, colsA: number, colsB: number): number[] {
  const C = new Array<number>(rowsA * colsB).fill(0);
  for (let i = 0; i < rowsA; i++) {
    for (let k = 0; k < colsA; k++) {
      const aik = A[i * colsA + k];
      if (aik === 0) continue;
      for (let j = 0; j < colsB; j++) {
        C[i * colsB + j] += aik * B[k * colsB + j];
      }
    }
  }
  return C;
}

function transpose(A: number[], rows: number, cols: number): number[] {
  const T = new Array<number>(cols * rows);
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      T[j * rows + i] = A[i * cols + j];
    }
  }
  return T;
}

function invertMatrix(M: number[], n: number): number[] | null {
  const A = M.slice();
  const inv = createIdentity(n);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(A[col * n + col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(A[r * n + col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-12) return null;

    if (pivotRow !== col) {
      for (let j = 0; j < n; j++) {
        const tmpA = A[col * n + j];
        A[col * n + j] = A[pivotRow * n + j];
        A[pivotRow * n + j] = tmpA;

        const tmpI = inv[col * n + j];
        inv[col * n + j] = inv[pivotRow * n + j];
        inv[pivotRow * n + j] = tmpI;
      }
    }

    const pivot = A[col * n + col];
    for (let j = 0; j < n; j++) {
      A[col * n + j] /= pivot;
      inv[col * n + j] /= pivot;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = A[r * n + col];
      if (factor === 0) continue;
      for (let j = 0; j < n; j++) {
        A[r * n + j] -= factor * A[col * n + j];
        inv[r * n + j] -= factor * inv[col * n + j];
      }
    }
  }
  return inv;
}

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

function sphericalToCartesian(origin: Vec3, rangeM: number, azRad: number, elRad: number): Vec3 {
  const cosEl = Math.cos(elRad);
  return {
    x: origin.x + rangeM * cosEl * Math.cos(azRad),
    y: Math.max(0, origin.y + rangeM * Math.sin(elRad)),
    z: origin.z + rangeM * cosEl * Math.sin(azRad),
  };
}

function computeUncertaintyRadius(P: number[]): number {
  const posTrace = Math.max(0, P[0 * 6 + 0] + P[1 * 6 + 1] + P[2 * 6 + 2]);
  // 1-sigma 3D RMS position uncertainty (clamped to readable tactical display bounds)
  return Math.min(450, Math.max(5.5, Math.sqrt(posTrace)));
}

/**
 * 6-State Extended Kalman Filter (CV model + multi-sensor spherical/Doppler Jacobian + Mahalanobis gating).
 * Enforces Ground-Truth Firewall: consumes only noisy sensor observations, never ground truth.
 */
export class PredictiveEkfTracker {
  private tracks = new Map<number, FusedTrack>();
  private processAccelStd = 7.5; // m/s^2 maneuvering uncertainty

  reset(): void {
    this.tracks.clear();
  }

  /**
   * Backward-compatible single-observation adapter (used by 04_THREEJS_UI_AND_DEPLOY tests).
   */
  updateFromObservation(obs: LegacySingleObservation): void {
    if (!obs.detected) {
      this.updateMultiSensor({
        targetIndex: obs.targetIndex,
        dt: obs.dt,
        radar: null,
        rf: null,
        eoir: null,
      });
      return;
    }

    const origin = { x: 0, y: 0, z: 0 };
    const isRadar = obs.snrDb >= 13;
    this.updateMultiSensor({
      targetIndex: obs.targetIndex,
      dt: obs.dt,
      radar: isRadar
        ? {
            sensorNodeId: "RADAR_XTAR3D",
            sensorOrigin: origin,
            rangeM: obs.rangeM,
            azimuthRad: obs.azimuthRad,
            elevationRad: obs.elevationRad,
            snrDb: obs.snrDb,
          }
        : null,
      rf:
        !isRadar && obs.rfDetected
          ? {
              sensorNodeId: "ESM_RF_JAMMER",
              sensorOrigin: origin,
              rangeM: obs.rangeM,
              azimuthRad: obs.azimuthRad,
              elevationRad: obs.elevationRad,
              snrDb: obs.snrDb,
            }
          : null,
      eoir:
        !isRadar && !obs.rfDetected
          ? {
              sensorNodeId: "EOIR_HEL_MSU",
              sensorOrigin: origin,
              rangeM: obs.rangeM,
              azimuthRad: obs.azimuthRad,
              elevationRad: obs.elevationRad,
              snrDb: obs.snrDb,
              hasLaserRangefinder: true,
            }
          : null,
    });
  }

  /**
   * Full multi-sensor EKF predict + sequential Joseph-form Kalman measurement update.
   */
  updateMultiSensor(obs: MultiSensorTargetObservation): void {
    const dt = Math.max(obs.dt, 1e-3);
    const existing = this.tracks.get(obs.targetIndex);
    const channels: SensorChannelObservation[] = [];
    if (obs.radar) channels.push(obs.radar);
    if (obs.eoir) channels.push(obs.eoir);
    if (obs.rf) channels.push(obs.rf);

    const anyDetection = channels.length > 0;

    if (!existing) {
      if (!anyDetection) return;
      const primary = channels[0];
      const cart = sphericalToCartesian(
        primary.sensorOrigin,
        primary.rangeM,
        primary.azimuthRad,
        primary.elevationRad
      );

      const posVar =
        primary.sensorNodeId === "RADAR_XTAR3D"
          ? 225.0
          : primary.sensorNodeId === "EOIR_HEL_MSU"
            ? 144.0
            : 2500.0;
      const velVar = 2500.0; // Initial velocity unknown (~50 m/s 1-sigma)
      const P = new Array<number>(36).fill(0);
      P[0] = posVar;
      P[7] = posVar;
      P[14] = posVar;
      P[21] = velVar;
      P[28] = velVar;
      P[35] = velVar;

      const track: FusedTrack = {
        id: obs.targetIndex,
        pos: cart,
        vel: { x: 0, y: 0, z: 0 },
        acc: { x: 0, y: 0, z: 0 },
        covariance: P,
        uncertaintyRadiusM: computeUncertaintyRadius(P),
        confirmedHits: 1,
        status: "TENTATIVE",
        snrDb: obs.radar?.snrDb ?? primary.snrDb,
        rfDetected: Boolean(obs.rf),
        eoirDetected: Boolean(obs.eoir),
        radarDetected: Boolean(obs.radar),
        opticalBirdHint: Boolean(obs.opticalBirdHint),
        jsDb: obs.jsDb ?? -99,
        laserEnergyNorm: obs.laserEnergyNorm ?? 0,
        jamProgressNorm: obs.jamProgressNorm ?? 0,
        targetStatusObs: obs.targetStatusObs ?? 0,
        lastMahalanobisSq: 0,
        lastUpdateAgeSec: 0,
        predictedPath: [],
      };
      this.tracks.set(obs.targetIndex, track);
      return;
    }

    // 1. EKF Predict Step: x_{k|k-1} = F x_{k-1}, P_{k|k-1} = F P F^T + Q
    const prevVel = { ...existing.vel };
    const F = createIdentity(6);
    F[0 * 6 + 3] = dt;
    F[1 * 6 + 4] = dt;
    F[2 * 6 + 5] = dt;

    const predX = existing.pos.x + existing.vel.x * dt;
    const predY = Math.max(0, existing.pos.y + existing.vel.y * dt);
    const predZ = existing.pos.z + existing.vel.z * dt;
    const xState = [predX, predY, predZ, existing.vel.x, existing.vel.y, existing.vel.z];

    const qa = this.processAccelStd * this.processAccelStd;
    const dt2 = dt * dt;
    const dt3 = dt2 * dt;
    const dt4 = dt3 * dt;
    const Q = new Array<number>(36).fill(0);
    const qpp = 0.25 * dt4 * qa;
    const qpv = 0.5 * dt3 * qa;
    const qvv = dt2 * qa;
    for (let i = 0; i < 3; i++) {
      Q[i * 6 + i] = qpp;
      Q[i * 6 + (i + 3)] = qpv;
      Q[(i + 3) * 6 + i] = qpv;
      Q[(i + 3) * 6 + (i + 3)] = qvv;
    }

    const FT = transpose(F, 6, 6);
    const FP = matMul(F, existing.covariance, 6, 6, 6);
    const P = matMul(FP, FT, 6, 6, 6);
    for (let i = 0; i < 36; i++) P[i] += Q[i];

    // If no detections arrived this tick -> COASTING
    if (!anyDetection) {
      existing.pos = { x: xState[0], y: xState[1], z: xState[2] };
      existing.vel = { x: xState[3], y: xState[4], z: xState[5] };
      existing.acc = { x: 0, y: 0, z: 0 };
      existing.covariance = P;
      existing.uncertaintyRadiusM = computeUncertaintyRadius(P);
      existing.status = "COASTING";
      existing.radarDetected = false;
      existing.rfDetected = false;
      existing.eoirDetected = false;
      existing.lastUpdateAgeSec += dt;
      if (obs.targetStatusObs !== undefined) existing.targetStatusObs = obs.targetStatusObs;
      existing.predictedPath = this.forecastTrajectory(existing.pos, existing.vel, 12, 1.0);
      return;
    }

    // 2. Sequential EKF Measurement Update across available sensor channels
    let anyAccepted = false;
    let lastMaha = 0;

    for (const ch of channels) {
      const dx = xState[0] - ch.sensorOrigin.x;
      const dy = xState[1] - ch.sensorOrigin.y;
      const dz = xState[2] - ch.sensorOrigin.z;
      const rhoXzSq = Math.max(dx * dx + dz * dz, 1e-4);
      const rhoXz = Math.sqrt(rhoXzSq);
      const rSq = Math.max(rhoXzSq + dy * dy, 1e-4);
      const r = Math.sqrt(rSq);

      const predRange = r;
      const predAz = Math.atan2(dz, dx);
      const predEl = Math.asin(Math.max(-1, Math.min(1, dy / r)));

      const useDoppler =
        ch.sensorNodeId === "RADAR_XTAR3D" && ch.radialVelMps !== undefined && existing.confirmedHits >= 1;
      const mDim = useDoppler ? 4 : 3;

      const yInnov = new Array<number>(mDim);
      yInnov[0] = ch.rangeM - predRange;
      yInnov[1] = wrapAngle(ch.azimuthRad - predAz);
      yInnov[2] = ch.elevationRad - predEl;

      const H = new Array<number>(mDim * 6).fill(0);
      // dr/dp
      H[0 * 6 + 0] = dx / r;
      H[0 * 6 + 1] = dy / r;
      H[0 * 6 + 2] = dz / r;
      // daz/dp
      H[1 * 6 + 0] = -dz / rhoXzSq;
      H[1 * 6 + 2] = dx / rhoXzSq;
      // del/dp
      H[2 * 6 + 0] = -(dx * dy) / (rSq * rhoXz);
      H[2 * 6 + 1] = rhoXz / rSq;
      H[2 * 6 + 2] = -(dz * dy) / (rSq * rhoXz);

      if (useDoppler) {
        const vx = xState[3];
        const vy = xState[4];
        const vz = xState[5];
        const predVr = -(dx * vx + dy * vy + dz * vz) / r;
        yInnov[3] = (ch.radialVelMps as number) - predVr;

        const ux = dx / r;
        const uy = dy / r;
        const uz = dz / r;
        H[3 * 6 + 0] = -(vx + predVr * ux) / r;
        H[3 * 6 + 1] = -(vy + predVr * uy) / r;
        H[3 * 6 + 2] = -(vz + predVr * uz) / r;
        H[3 * 6 + 3] = -ux;
        H[3 * 6 + 4] = -uy;
        H[3 * 6 + 5] = -uz;
      }

      // Measurement noise covariance R tailored to sensor physics
      const R = new Array<number>(mDim * mDim).fill(0);
      if (ch.sensorNodeId === "RADAR_XTAR3D") {
        const snrLin = Math.max(1.0, Math.pow(10, ch.snrDb / 10));
        const sigmaR = Math.max(6.0, C_LIGHT / (2 * RADAR_BW * Math.sqrt(2 * snrLin)));
        const sigmaAng = Math.max(0.0025, 0.015 / Math.sqrt(2 * snrLin));
        R[0 * mDim + 0] = sigmaR * sigmaR;
        R[1 * mDim + 1] = sigmaAng * sigmaAng;
        R[2 * mDim + 2] = sigmaAng * sigmaAng;
        if (useDoppler) R[3 * mDim + 3] = 0.65 * 0.65;
      } else if (ch.sensorNodeId === "EOIR_HEL_MSU") {
        const sigmaR = ch.hasLaserRangefinder !== false && ch.rangeM <= 3800 ? 5.0 : 160.0;
        const sigmaAng = 0.0045;
        R[0 * mDim + 0] = sigmaR * sigmaR;
        R[1 * mDim + 1] = sigmaAng * sigmaAng;
        R[2 * mDim + 2] = sigmaAng * sigmaAng;
      } else {
        // ESM Passive RF DF: sharp bearing, coarse Friis RSSI range
        R[0 * mDim + 0] = 340.0 * 340.0;
        R[1 * mDim + 1] = 0.026 * 0.026;
        R[2 * mDim + 2] = 0.034 * 0.034;
      }

      const HT = transpose(H, mDim, 6);
      const PHT = matMul(P, HT, 6, 6, mDim);
      const S = matMul(H, PHT, mDim, 6, mDim);
      for (let i = 0; i < mDim * mDim; i++) S[i] += R[i];

      const Sinv = invertMatrix(S, mDim);
      if (!Sinv) continue;

      // Mahalanobis innovation gating: d^2 = y^T S^{-1} y
      const SinvY = matMul(Sinv, yInnov, mDim, mDim, 1);
      let mahaSq = 0;
      for (let i = 0; i < mDim; i++) mahaSq += yInnov[i] * SinvY[i];
      lastMaha = mahaSq;

      // Relax gate during early track acquisition or recovery after coasting
      const gateThreshold =
        existing.confirmedHits < 3 || existing.status === "COASTING" ? 120.0 : 24.0;
      if (mahaSq > gateThreshold) {
        continue;
      }

      // Kalman Gain K = P H^T S^{-1} (6 x mDim)
      const K = matMul(PHT, Sinv, 6, mDim, mDim);
      const Ky = matMul(K, yInnov, 6, mDim, 1);
      for (let i = 0; i < 6; i++) {
        xState[i] += Ky[i];
      }
      xState[1] = Math.max(0, xState[1]);

      // Joseph-form covariance update: P = (I - K H) P (I - K H)^T + K R K^T
      const I6 = createIdentity(6);
      const KH = matMul(K, H, 6, mDim, 6);
      const IminusKH = new Array<number>(36);
      for (let i = 0; i < 36; i++) IminusKH[i] = I6[i] - KH[i];
      const left = matMul(IminusKH, P, 6, 6, 6);
      const IminusKHT = transpose(IminusKH, 6, 6);
      const term1 = matMul(left, IminusKHT, 6, 6, 6);

      const KR = matMul(K, R, 6, mDim, mDim);
      const KT = transpose(K, 6, mDim);
      const term2 = matMul(KR, KT, 6, mDim, 6);

      for (let i = 0; i < 36; i++) P[i] = term1[i] + term2[i];
      anyAccepted = true;
    }

    existing.pos = { x: xState[0], y: xState[1], z: xState[2] };
    existing.vel = { x: xState[3], y: xState[4], z: xState[5] };
    existing.acc = {
      x: Math.max(-40, Math.min(40, (existing.vel.x - prevVel.x) / dt)),
      y: Math.max(-40, Math.min(40, (existing.vel.y - prevVel.y) / dt)),
      z: Math.max(-40, Math.min(40, (existing.vel.z - prevVel.z) / dt)),
    };
    existing.covariance = P;
    existing.uncertaintyRadiusM = computeUncertaintyRadius(P);
    existing.lastMahalanobisSq = lastMaha;
    existing.snrDb = obs.radar?.snrDb ?? existing.snrDb;
    existing.radarDetected = Boolean(obs.radar);
    existing.rfDetected = Boolean(obs.rf);
    existing.eoirDetected = Boolean(obs.eoir);
    if (obs.opticalBirdHint !== undefined) {
      existing.opticalBirdHint = obs.opticalBirdHint;
    }
    if (obs.jsDb !== undefined) existing.jsDb = obs.jsDb;
    if (obs.laserEnergyNorm !== undefined) existing.laserEnergyNorm = obs.laserEnergyNorm;
    if (obs.jamProgressNorm !== undefined) existing.jamProgressNorm = obs.jamProgressNorm;
    if (obs.targetStatusObs !== undefined) existing.targetStatusObs = obs.targetStatusObs;

    if (anyAccepted) {
      existing.confirmedHits += 1;
      existing.status = existing.confirmedHits >= 3 ? "CONFIRMED" : "TENTATIVE";
      existing.lastUpdateAgeSec = 0;
    } else {
      existing.status = "COASTING";
      existing.lastUpdateAgeSec += dt;
    }

    existing.predictedPath = this.forecastTrajectory(existing.pos, existing.vel, 12, 1.0);
  }

  forecastTrajectory(pos: Vec3, vel: Vec3, steps: number, stepSec: number): Vec3[] {
    const pts: Vec3[] = [];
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

  getTrack(id: number): FusedTrack | undefined {
    return this.tracks.get(id);
  }
}
