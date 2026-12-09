import type { EffectorAction } from "./schemas";

export const RL_ACTIONS: readonly EffectorAction[] = [
  "TRACK_AND_MONITOR",
  "SOFT_KILL_EW_JAM",
  "OPTICAL_DAZZLE",
  "DIRECTED_ENERGY_HEL",
  "HARD_KILL_35MM_CIWS",
  "HARD_KILL_VLS_MISSILE",
];

export const ACTION_INR_COST: Record<EffectorAction, number> = {
  TRACK_AND_MONITOR: 0,
  SOFT_KILL_EW_JAM: 80,
  OPTICAL_DAZZLE: 80,
  DIRECTED_ENERGY_HEL: 400,
  HARD_KILL_35MM_CIWS: 45000,
  HARD_KILL_VLS_MISSILE: 12000000,
};

export interface LinUcbContextInput {
  rangeM: number;
  closingSpeedMps: number;
  rfDetected: boolean;
  maskEtaS: number;
  maneuverProb: number;
  humidityExtinction: number;
  vlsAmmoFrac: number;
  houseCollateralRisk: boolean;
  isFriendlyIff: boolean;
  isBiologicalBird: boolean;
}

export interface RlPolicyStats {
  totalDefenseSpendInr: number;
  destroyedThreatValueInr: number;
  costExchangeRatio: number;
  killsRecorded: number;
  costPerKillSparkline: number[];
}

const DIM = 8;

function identityMatrix(n: number): number[] {
  const m = new Array<number>(n * n).fill(0);
  for (let i = 0; i < n; i++) m[i * n + i] = 1;
  return m;
}

function invertMatrix(M: number[], n: number): number[] {
  const aug = new Array<number>(n * 2 * n).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) aug[i * 2 * n + j] = M[i * n + j];
    aug[i * 2 * n + n + i] = 1;
  }
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(aug[r * 2 * n + col]) > Math.abs(aug[pivot * 2 * n + col])) {
        pivot = r;
      }
    }
    if (pivot !== col) {
      for (let k = 0; k < 2 * n; k++) {
        const tmp = aug[col * 2 * n + k];
        aug[col * 2 * n + k] = aug[pivot * 2 * n + k];
        aug[pivot * 2 * n + k] = tmp;
      }
    }
    const diag = Math.abs(aug[col * 2 * n + col]) < 1e-8 ? 1e-8 : aug[col * 2 * n + col];
    for (let k = 0; k < 2 * n; k++) aug[col * 2 * n + k] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r * 2 * n + col];
      for (let k = 0; k < 2 * n; k++) aug[r * 2 * n + k] -= factor * aug[col * 2 * n + k];
    }
  }
  const inv = new Array<number>(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) inv[i * n + j] = aug[i * 2 * n + n + j];
  }
  return inv;
}

function matVec(A: number[], x: number[], n: number): number[] {
  const y = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s += A[i * n + j] * x[j];
    y[i] = s;
  }
  return y;
}

function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function encodeLinUcbContext(c: LinUcbContextInput): number[] {
  return [
    Math.min(1, c.rangeM / 6000),
    Math.min(1, Math.max(0, c.closingSpeedMps) / 120),
    c.rfDetected ? 1 : 0,
    Math.min(1, c.maskEtaS / 15),
    Math.max(0, Math.min(1, c.maneuverProb)),
    Math.max(0, Math.min(1, c.humidityExtinction)),
    Math.max(0, Math.min(1, c.vlsAmmoFrac)),
    c.houseCollateralRisk ? 1 : 0,
  ];
}

/**
 * 8-Feature Online LinUCB Contextual Bandit + GUARDIAN ROE Safety Shield.
 */
export class LinUcbBanditPolicy {
  private alpha = 0.65;
  private armsA = new Map<EffectorAction, number[]>();
  private armsB = new Map<EffectorAction, number[]>();
  private totalDefenseSpendInr = 0;
  private destroyedThreatValueInr = 0;
  private killsRecorded = 0;
  private costPerKillSparkline: number[] = [];

  constructor() {
    this.reset();
  }

  reset(): void {
    this.totalDefenseSpendInr = 0;
    this.destroyedThreatValueInr = 0;
    this.killsRecorded = 0;
    this.costPerKillSparkline = [];
    for (const act of RL_ACTIONS) {
      this.armsA.set(act, identityMatrix(DIM));
      const b = new Array<number>(DIM).fill(0);
      // Light domain initialization priors aligned with real economic cost
      if (act === "SOFT_KILL_EW_JAM") b[2] = 1.4;
      if (act === "OPTICAL_DAZZLE") b[0] = 0.9;
      if (act === "DIRECTED_ENERGY_HEL") b[5] = -0.35;
      if (act === "HARD_KILL_35MM_CIWS") b[7] = -3.0;
      if (act === "HARD_KILL_VLS_MISSILE") b[6] = 0.5;
      this.armsB.set(act, b);
    }
  }

  selectAction(ctx: LinUcbContextInput): {
    action: EffectorAction;
    ucbScore: number;
    roeBlocked: EffectorAction[];
  } {
    // GUARDIAN ROE Safety Shield: mandatory weapons hold on IFF / biological
    if (ctx.isFriendlyIff || ctx.isBiologicalBird) {
      return {
        action: "TRACK_AND_MONITOR",
        ucbScore: 0,
        roeBlocked: [
          "SOFT_KILL_EW_JAM",
          "OPTICAL_DAZZLE",
          "DIRECTED_ENERGY_HEL",
          "HARD_KILL_35MM_CIWS",
          "HARD_KILL_VLS_MISSILE",
        ],
      };
    }

    const x = encodeLinUcbContext(ctx);
    const roeBlocked: EffectorAction[] = [];
    let bestAct: EffectorAction = "TRACK_AND_MONITOR";
    let bestUcb = -1e9;

    for (const act of RL_ACTIONS) {
      if (act === "HARD_KILL_35MM_CIWS" && ctx.houseCollateralRisk) {
        roeBlocked.push(act);
        continue;
      }
      if (act === "SOFT_KILL_EW_JAM" && !ctx.rfDetected) continue;
      if (act === "HARD_KILL_VLS_MISSILE" && ctx.vlsAmmoFrac <= 0) continue;

      const A = this.armsA.get(act)!;
      const b = this.armsB.get(act)!;
      const Ainv = invertMatrix(A, DIM);
      const theta = matVec(Ainv, b, DIM);
      const Ax = matVec(Ainv, x, DIM);
      const ucb = dot(theta, x) + this.alpha * Math.sqrt(Math.max(0, dot(x, Ax)));
      if (ucb > bestUcb) {
        bestUcb = ucb;
        bestAct = act;
      }
    }

    return { action: bestAct, ucbScore: bestUcb, roeBlocked };
  }

  recordOutcome(
    action: EffectorAction,
    ctx: LinUcbContextInput,
    killed: boolean,
    threatValueInr = 3500000
  ): void {
    const costInr = ACTION_INR_COST[action];
    this.totalDefenseSpendInr += costInr;
    if (killed) {
      this.killsRecorded++;
      this.destroyedThreatValueInr += threatValueInr;
      this.costPerKillSparkline.push(Math.round(costInr / 1000)); // k₹ per kill
      if (this.costPerKillSparkline.length > 24) this.costPerKillSparkline.shift();
    }

    // Normalized LinUCB reward: +1.0 for low-cost kill, penalized by VLS expenditure or miss
    const costNorm = Math.min(1.0, Math.log10(costInr + 10) / 8.0);
    const reward = killed ? 1.2 - 0.55 * costNorm : -0.35 - 0.2 * costNorm;

    const x = encodeLinUcbContext(ctx);
    const A = this.armsA.get(action)!;
    const b = this.armsB.get(action)!;
    for (let i = 0; i < DIM; i++) {
      b[i] += reward * x[i];
      for (let j = 0; j < DIM; j++) {
        A[i * DIM + j] += x[i] * x[j];
      }
    }
  }

  getStats(): RlPolicyStats {
    const costExchangeRatio =
      this.totalDefenseSpendInr > 0
        ? this.destroyedThreatValueInr / this.totalDefenseSpendInr
        : this.destroyedThreatValueInr > 0
          ? 999
          : 0;
    return {
      totalDefenseSpendInr: this.totalDefenseSpendInr,
      destroyedThreatValueInr: this.destroyedThreatValueInr,
      costExchangeRatio: Number(costExchangeRatio.toFixed(2)),
      killsRecorded: this.killsRecorded,
      costPerKillSparkline: [...this.costPerKillSparkline],
    };
  }
}
