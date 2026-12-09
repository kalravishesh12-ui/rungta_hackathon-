import type { NodeId } from "./schemas";

export type ScenarioId =
  | "SEAD_RAID"
  | "BLINDED_RADAR"
  | "DARK_SWARM"
  | "SATURATION_WAVE";

export interface ScenarioTargetSpawn {
  idx: number;
  label: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rcsM2: number;
  rfWatts: number;
  warheadKg: number;
  targetNodeIdx: number; // 0..5 or -1
  signatureClass: 0 | 1; // 0=DRONE, 1=AVIAN_BIOLOGICAL
}

export interface ScenarioDefinition {
  id: ScenarioId;
  shortTitle: string;
  title: string;
  description: string;
  seed: number;
  initialNodeHpOverrides: Partial<Record<NodeId, number>>;
  targets: ScenarioTargetSpawn[];
}

export const TACTICAL_SCENARIOS: Record<ScenarioId, ScenarioDefinition> = {
  SEAD_RAID: {
    id: "SEAD_RAID",
    shortTitle: "SEAD RAID",
    title: "Scenario 1 — SEAD Radar-Hunter Raid",
    description:
      "2 anti-radiation kamikaze drones dive toward NODE-01 (X-TAR3D Radar), 1 loitering munition targets NODE-06 (C2 Bunker), and 1 avian decoy tests ROE discipline.",
    seed: 104729,
    initialNodeHpOverrides: {},
    targets: [
      {
        idx: 0,
        label: "SEAD-01",
        x: -1180,
        y: 340,
        z: 1920,
        vx: 38,
        vy: -10,
        vz: -68,
        rcsM2: 0.08,
        rfWatts: 2.2,
        warheadKg: 8.5,
        targetNodeIdx: 0, // NODE-01 Radar
        signatureClass: 0,
      },
      {
        idx: 1,
        label: "SEAD-02",
        x: 680,
        y: 410,
        z: 2150,
        vx: -28,
        vy: -11,
        vz: -66,
        rcsM2: 0.075,
        rfWatts: 2.0,
        warheadKg: 8.5,
        targetNodeIdx: 0, // NODE-01 Radar
        signatureClass: 0,
      },
      {
        idx: 2,
        label: "LOITER-03",
        x: 1950,
        y: 480,
        z: -1450,
        vx: -54,
        vy: -9,
        vz: 40,
        rcsM2: 0.11,
        rfWatts: 1.8,
        warheadKg: 12.0,
        targetNodeIdx: 5, // NODE-06 C2 Bunker
        signatureClass: 0,
      },
      {
        idx: 3,
        label: "BIO-04",
        x: 740,
        y: 190,
        z: 760,
        vx: -9,
        vy: 0,
        vz: -7,
        rcsM2: 0.015,
        rfWatts: 0.0,
        warheadKg: 0.0,
        targetNodeIdx: -1, // Avian decoy
        signatureClass: 1,
      },
    ],
  },

  BLINDED_RADAR: {
    id: "BLINDED_RADAR",
    shortTitle: "BLINDED RADAR",
    title: "Scenario 2 — Blinded Radar Degraded Mode",
    description:
      "NODE-01 (X-TAR3D Radar) starts destroyed (0 HP). Passive RF DF (NODE-03) and MSU EO/IR optics (NODE-02) cue tracks into 30 kW HEL and CIWS interception.",
    seed: 204811,
    initialNodeHpOverrides: {
      RADAR_XTAR3D: 0,
    },
    targets: [
      {
        idx: 0,
        label: "RAID-01",
        x: 1550,
        y: 360,
        z: 1420,
        vx: -42,
        vy: -8,
        vz: -39,
        rcsM2: 0.09,
        rfWatts: 2.5,
        warheadKg: 9.0,
        targetNodeIdx: 1, // NODE-02 MSU
        signatureClass: 0,
      },
      {
        idx: 1,
        label: "DARK-02",
        x: 1750,
        y: 280,
        z: -620,
        vx: -48,
        vy: -7,
        vz: 20,
        rcsM2: 0.06,
        rfWatts: 0.0,
        warheadKg: 7.5,
        targetNodeIdx: 5, // NODE-06 C2
        signatureClass: 0,
      },
      {
        idx: 2,
        label: "ESM-HUNT-03",
        x: -1480,
        y: 320,
        z: -1620,
        vx: 44,
        vy: -9,
        vz: 46,
        rcsM2: 0.08,
        rfWatts: 2.4,
        warheadKg: 8.0,
        targetNodeIdx: 2, // NODE-03 ESM
        signatureClass: 0,
      },
    ],
  },

  DARK_SWARM: {
    id: "DARK_SWARM",
    shortTitle: "DARK SWARM",
    title: "Scenario 3 — Dark Fiber-Optic Swarm",
    description:
      "4 RF-silent autonomous/fiber-optic drones (0 W emission) immune to NODE-03 EW jamming, forcing TEWA escalation to 30 kW HEL and 35 mm AHEAD CIWS.",
    seed: 309123,
    initialNodeHpOverrides: {},
    targets: [
      {
        idx: 0,
        label: "FIBER-01",
        x: 1420,
        y: 270,
        z: 1120,
        vx: -39,
        vy: -7,
        vz: -30,
        rcsM2: 0.055,
        rfWatts: 0.0,
        warheadKg: 6.0,
        targetNodeIdx: 1, // NODE-02 HEL
        signatureClass: 0,
      },
      {
        idx: 1,
        label: "FIBER-02",
        x: -1360,
        y: 290,
        z: 1320,
        vx: 38,
        vy: -8,
        vz: -33,
        rcsM2: 0.055,
        rfWatts: 0.0,
        warheadKg: 6.0,
        targetNodeIdx: 0, // NODE-01 Radar
        signatureClass: 0,
      },
      {
        idx: 2,
        label: "FIBER-03",
        x: 780,
        y: 310,
        z: 1680,
        vx: -21,
        vy: -8,
        vz: -42,
        rcsM2: 0.06,
        rfWatts: 0.0,
        warheadKg: 6.5,
        targetNodeIdx: 4, // NODE-05 CIWS
        signatureClass: 0,
      },
      {
        idx: 3,
        label: "FIBER-04",
        x: -1150,
        y: 330,
        z: -1480,
        vx: 34,
        vy: -8,
        vz: 43,
        rcsM2: 0.06,
        rfWatts: 0.0,
        warheadKg: 8.0,
        targetNodeIdx: 5, // NODE-06 C2
        signatureClass: 0,
      },
    ],
  },

  SATURATION_WAVE: {
    id: "SATURATION_WAVE",
    shortTitle: "SATURATION WAVE",
    title: "Scenario 4 — Saturation Wave",
    description:
      "6 concurrent multi-axis targets diving toward all 6 battery nodes simultaneously, testing CPA breach sorting and multi-tier effector allocation.",
    seed: 419901,
    initialNodeHpOverrides: {},
    targets: [
      {
        idx: 0,
        label: "WAVE-01",
        x: -1850,
        y: 420,
        z: 1650,
        vx: 52,
        vy: -11,
        vz: -48,
        rcsM2: 0.085,
        rfWatts: 2.0,
        warheadKg: 8.5,
        targetNodeIdx: 0,
        signatureClass: 0,
      },
      {
        idx: 1,
        label: "WAVE-02",
        x: 1720,
        y: 370,
        z: 1580,
        vx: -46,
        vy: -10,
        vz: -44,
        rcsM2: 0.065,
        rfWatts: 0.0,
        warheadKg: 7.5,
        targetNodeIdx: 1,
        signatureClass: 0,
      },
      {
        idx: 2,
        label: "WAVE-03",
        x: -1580,
        y: 340,
        z: -1740,
        vx: 45,
        vy: -9,
        vz: 48,
        rcsM2: 0.075,
        rfWatts: 1.9,
        warheadKg: 7.5,
        targetNodeIdx: 2,
        signatureClass: 0,
      },
      {
        idx: 3,
        label: "WAVE-04",
        x: 2150,
        y: 460,
        z: -1620,
        vx: -58,
        vy: -11,
        vz: 43,
        rcsM2: 0.095,
        rfWatts: 2.3,
        warheadKg: 9.0,
        targetNodeIdx: 3,
        signatureClass: 0,
      },
      {
        idx: 4,
        label: "WAVE-05",
        x: 520,
        y: 350,
        z: 2050,
        vx: -14,
        vy: -9,
        vz: -55,
        rcsM2: 0.07,
        rfWatts: 0.0,
        warheadKg: 7.0,
        targetNodeIdx: 4,
        signatureClass: 0,
      },
      {
        idx: 5,
        label: "WAVE-06",
        x: -2250,
        y: 520,
        z: -950,
        vx: 66,
        vy: -13,
        vz: 27,
        rcsM2: 0.12,
        rfWatts: 1.6,
        warheadKg: 12.0,
        targetNodeIdx: 5,
        signatureClass: 0,
      },
    ],
  },
};

export const SCENARIO_ORDER: ScenarioId[] = [
  "SEAD_RAID",
  "BLINDED_RADAR",
  "DARK_SWARM",
  "SATURATION_WAVE",
];
