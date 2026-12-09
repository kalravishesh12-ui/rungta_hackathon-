import type { Vec3 } from "./ekfPredictor";

export type TimeOfDay = 0 | 1 | 2; // 0 = DAY, 1 = DUSK, 2 = NIGHT

export const TIME_OF_DAY_LABELS: Record<TimeOfDay, "DAY" | "DUSK" | "NIGHT"> = {
  0: "DAY",
  1: "DUSK",
  2: "NIGHT",
};

export interface CivilianHouseAabb {
  id: number;
  label: string;
  x: number;
  y: number; // ground height h(x, z)
  z: number;
  width: number; // X extent = 18m
  depth: number; // Z extent = 14m
  height: number; // Y extent = 8.5m
}

export function smoothstep(x: number, edge0: number, edge1: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Shared deterministic terrain heightfield (millimeter-identical to cpp/shield_kernel.cpp).
 * Central FOB plateau (r < 185m) is flat at h = 0m; surrounding ridges rise up to ~78m.
 */
export function getTerrainHeight(x: number, z: number): number {
  const rFob = Math.hypot(x, z);
  const s = smoothstep(rFob, 185.0, 440.0);
  if (s <= 0.0) return 0.0;
  const wave =
    38.0 * Math.sin(0.0052 * x) * Math.cos(0.0052 * z) +
    22.0 * Math.cos(0.0088 * x + 0.0041 * z) +
    18.0;
  return s * Math.max(0.0, wave);
}

/**
 * Exact Section 2.1 Radial 14 Civilian House AABBs:
 * angle = (2 * PI * h) / 14 + 0.22, radius = 320 + (h % 4) * 85
 * Box dimensions: 18m x 14m x 8.5m above terrain_height(cx, cz)
 */
export const CIVILIAN_HOUSES: readonly CivilianHouseAabb[] = Array.from(
  { length: 14 },
  (_, h) => {
    const angle = (2.0 * Math.PI * h) / 14.0 + 0.22;
    const radius = 320.0 + (h % 4) * 85.0;
    const x = radius * Math.cos(angle);
    const z = radius * Math.sin(angle);
    return {
      id: h,
      label: `HOUSE-${String(h).padStart(2, "0")}`,
      x,
      y: getTerrainHeight(x, z),
      z,
      width: 18.0,
      depth: 14.0,
      height: 8.5,
    };
  }
);

/**
 * Deterministic 24-step ray-march LOS check matching C++ is_los_occluded().
 */
export function isLosOccludedTs(a: Vec3, b: Vec3): boolean {
  const steps = 24;
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const z = a.z + (b.z - a.z) * t;
    if (y < getTerrainHeight(x, z) + 0.5) {
      return true;
    }
  }
  return false;
}
