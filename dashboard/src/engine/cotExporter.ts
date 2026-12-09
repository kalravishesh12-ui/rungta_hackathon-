import type { OperatorAuditEntry } from "@/types/v51";
import type { FusedTrack, Vec3 } from "./ekfPredictor";
import type { NodeId } from "./schemas";
import type { BatteryNodeState } from "./tewaPolicy";
import type { MctsPlanSnapshot } from "./wasmKernel";

// Raipur / Bhilai reference datum (21.2514°N, 81.6296°E)
const ORIGIN_LAT = 21.2514;
const ORIGIN_LON = 81.6296;
const METERS_PER_DEG_LAT = 110750.0;
const METERS_PER_DEG_LON = 111320.0 * Math.cos((ORIGIN_LAT * Math.PI) / 180);

export function localToWgs84(pos: Vec3): { lat: number; lon: number; hae: number } {
  return {
    lat: Number((ORIGIN_LAT + pos.z / METERS_PER_DEG_LAT).toFixed(6)),
    lon: Number((ORIGIN_LON + pos.x / METERS_PER_DEG_LON).toFixed(6)),
    hae: Number((295.0 + pos.y).toFixed(1)),
  };
}

function escapeXml(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Serializes active tracks, battery nodes, and operator/ROE audit trail into
 * MIL-STD-2525D / Cursor-on-Target (CoT) v2.0 XML compatible with ATAK / TAK Server.
 */
export function generateCotXml(
  tracks: FusedTrack[],
  nodes: Record<NodeId, BatteryNodeState>,
  mctsPlan?: MctsPlanSnapshot,
  auditTrail: readonly OperatorAuditEntry[] = []
): string {
  const now = new Date();
  const stale = new Date(now.getTime() + 15000);
  const tStr = now.toISOString();
  const sStr = stale.toISOString();

  const events: string[] = [];

  for (const trk of tracks) {
    if (trk.targetStatusObs === 2) continue;
    const coord = localToWgs84(trk.pos);
    const spd = Math.hypot(trk.vel.x, trk.vel.y, trk.vel.z);
    const courseDeg = ((Math.atan2(trk.vel.x, trk.vel.z) * 180) / Math.PI + 360) % 360;
    const cotType = trk.iffConfirmed
      ? "a-f-A-C-F"
      : trk.opticalBirdHint
        ? "a-n-A"
        : "a-h-A-M-F-Q";
    const callsign = trk.iffConfirmed
      ? `IFF-CIVIL-${trk.id + 1}`
      : trk.opticalBirdHint
        ? `AVIAN-${trk.id + 1}`
        : `HOSTILE-UAS-${trk.id + 1}`;
    const goalCode = mctsPlan?.perTrack[trk.id]?.inferredGoalNodeId ?? "C2_SKYMASTER";
    const ce = Math.max(5, Math.round(trk.uncertaintyRadiusM));

    events.push(
      `  <event version="2.0" uid="BHARAT-TRK-${trk.id + 1}" type="${cotType}" how="m-g" time="${tStr}" start="${tStr}" stale="${sStr}">\n` +
        `    <point lat="${coord.lat}" lon="${coord.lon}" hae="${coord.hae}" ce="${ce}" le="12.0"/>\n` +
        `    <detail>\n` +
        `      <contact callsign="${escapeXml(callsign)}"/>\n` +
        `      <track speed="${spd.toFixed(1)}" course="${courseDeg.toFixed(1)}"/>\n` +
        `      <remarks>status=${trk.status} rf=${trk.rfDetected} acoustic=${Boolean(trk.acousticDetected)} goal=${goalCode}</remarks>\n` +
        `    </detail>\n` +
        `  </event>`
    );
  }

  for (const node of Object.values(nodes)) {
    const coord = localToWgs84(node.pos);
    events.push(
      `  <event version="2.0" uid="BHARAT-${node.code}" type="a-f-G-U-C-A" how="h-g" time="${tStr}" start="${tStr}" stale="${sStr}">\n` +
        `    <point lat="${coord.lat}" lon="${coord.lon}" hae="${coord.hae}" ce="2.0" le="2.0"/>\n` +
        `    <detail><contact callsign="${escapeXml(node.code)}"/><remarks>hp=${Math.round(node.hp)}/${node.maxHp} ammo=${node.ammo}</remarks></detail>\n` +
        `  </event>`
    );
  }

  const auditXml =
    auditTrail.length > 0
      ? `\n  <auditTrail count="${auditTrail.length}">\n` +
        auditTrail
          .map(
            (e) =>
              `    <entry id="${escapeXml(e.id)}" time="${escapeXml(e.timestampIso)}" simTimeSec="${e.simTimeSec.toFixed(1)}" action="${escapeXml(e.action)}"${e.trackId !== undefined ? ` trackId="${e.trackId}"` : ""}${e.effector ? ` effector="${escapeXml(e.effector)}"` : ""}${e.nodeId ? ` nodeId="${escapeXml(e.nodeId)}"` : ""} authorized="${String(e.authorized)}" reason="${escapeXml(e.reason)}"/>`
          )
          .join("\n") +
        `\n  </auditTrail>`
      : "";

  return `<?xml version="1.0" encoding="UTF-8"?>\n<bharatShieldCotFeed generatedAt="${tStr}">\n${events.join("\n")}${auditXml}\n</bharatShieldCotFeed>\n`;
}

export function generateGeoJson(
  tracks: FusedTrack[],
  nodes: Record<NodeId, BatteryNodeState>,
  mctsPlan?: MctsPlanSnapshot
) {
  const features = [
    ...tracks
      .filter((t) => t.targetStatusObs !== 2)
      .map((t) => {
        const w = localToWgs84(t.pos);
        return {
          type: "Feature" as const,
          geometry: { type: "Point" as const, coordinates: [w.lon, w.lat, w.hae] },
          properties: {
            kind: t.iffConfirmed ? "FRIENDLY_IFF" : t.opticalBirdHint ? "AVIAN" : "HOSTILE_TRACK",
            trackId: t.id,
            uncertaintyRadiusM: t.uncertaintyRadiusM,
            inferredGoalNode: mctsPlan?.perTrack[t.id]?.inferredGoalNodeId ?? null,
            recommendedAction: mctsPlan?.perTrack[t.id]?.bestAction ?? null,
          },
        };
      }),
    ...Object.values(nodes).map((n) => {
      const w = localToWgs84(n.pos);
      return {
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [w.lon, w.lat, w.hae] },
        properties: {
          kind: "BATTERY_NODE",
          code: n.code,
          hp: n.hp,
          ammo: n.ammo,
          status: n.status,
        },
      };
    }),
  ];
  return {
    type: "FeatureCollection" as const,
    features,
  };
}
