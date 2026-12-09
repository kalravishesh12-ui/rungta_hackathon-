import type { FusedTrack } from "./ekfPredictor";
import type {
  InterceptorSnapshot,
  NodeId,
  NodeStateSnapshot,
  SingleSelectedEntity,
  TimelineTickEvent,
  TrackHistoryFrame,
  TrackTrailPoint,
} from "@/types/v51";

const DEFAULT_HISTORY_WINDOW_SEC = 60;
const DEFAULT_TRAIL_WINDOW_SEC = 30;
const SAMPLE_INTERVAL_SEC = 0.2; // 5 Hz history capture
const MAX_TIMELINE_EVENTS = 250;

function cloneTrack(t: FusedTrack): FusedTrack {
  return {
    ...t,
    pos: { ...t.pos },
    vel: { ...t.vel },
    acc: { ...t.acc },
    covariance: [...t.covariance],
    predictedPath5s: t.predictedPath5s ? { ...t.predictedPath5s } : undefined,
    predictedPath10s: t.predictedPath10s ? { ...t.predictedPath10s } : undefined,
    predictedPath15s: t.predictedPath15s ? { ...t.predictedPath15s } : undefined,
    predictedPath: t.predictedPath.map((p) => ({ ...p })),
  };
}

function cloneNode(n: NodeStateSnapshot): NodeStateSnapshot {
  return { ...n, pos: { ...n.pos } };
}

function cloneInterceptor(m: InterceptorSnapshot): InterceptorSnapshot {
  return { ...m, pos: { ...m.pos }, vel: { ...m.vel } };
}

/**
 * Bidirectional simulation history ring-buffer supporting:
 * - -60s .. 0s frame snapshots (5 Hz) for timeline scrubbing
 * - 30s per-track trails with coasting/sensor-lost gap markers
 * - Timeline event ticks (DETECTION, CUSUM_CHANGE, ROE_VETO, ENGAGEMENT, REGIME)
 */
export class SimulationHistoryBuffer {
  private frames: TrackHistoryFrame[] = [];
  private trailsByTrack = new Map<number, TrackTrailPoint[]>();
  private events: TimelineTickEvent[] = [];
  private lastRecordedSimSec = -Infinity;
  private eventSeq = 0;

  reset(): void {
    this.frames = [];
    this.trailsByTrack.clear();
    this.events = [];
    this.lastRecordedSimSec = -Infinity;
    this.eventSeq = 0;
  }

  recordEvent(
    event: Omit<TimelineTickEvent, "id"> & { id?: string }
  ): TimelineTickEvent {
    const id = event.id ?? `evt-${++this.eventSeq}`;
    const full: TimelineTickEvent = { ...event, id };
    this.events.push(full);
    if (this.events.length > MAX_TIMELINE_EVENTS) {
      this.events.shift();
    }
    return full;
  }

  recordFrame(params: {
    simTimeSec: number;
    tracks: FusedTrack[];
    nodes: Record<NodeId, NodeStateSnapshot>;
    interceptors: InterceptorSnapshot[];
    force?: boolean;
  }): void {
    const { simTimeSec, tracks, nodes, interceptors, force = false } = params;
    if (!Number.isFinite(simTimeSec)) return;

    if (!force && simTimeSec - this.lastRecordedSimSec < SAMPLE_INTERVAL_SEC - 1e-4) {
      return;
    }
    this.lastRecordedSimSec = simTimeSec;

    // Append trail points for active tracks
    for (const trk of tracks) {
      if (trk.targetStatusObs === 2) continue;
      const list = this.trailsByTrack.get(trk.id) ?? [];
      list.push({
        x: trk.pos.x,
        y: trk.pos.y,
        z: trk.pos.z,
        timeSec: simTimeSec,
        coasting: trk.status === "COASTING",
      });
      const trailCutoff = simTimeSec - DEFAULT_TRAIL_WINDOW_SEC - 5;
      while (list.length > 0 && list[0].timeSec < trailCutoff) {
        list.shift();
      }
      this.trailsByTrack.set(trk.id, list);
    }

    const recentEvents = this.events.filter(
      (ev) => ev.simTimeSec >= simTimeSec - SAMPLE_INTERVAL_SEC && ev.simTimeSec <= simTimeSec + 1e-4
    );

    const frame: TrackHistoryFrame = {
      simTimeSec,
      tracks: tracks.map(cloneTrack),
      nodes: Object.values(nodes).map(cloneNode),
      interceptors: interceptors.map(cloneInterceptor),
      events: recentEvents,
    };

    this.frames.push(frame);
    const cutoffSec = simTimeSec - DEFAULT_HISTORY_WINDOW_SEC;
    while (this.frames.length > 1 && this.frames[0].simTimeSec < cutoffSec) {
      this.frames.shift();
    }
  }

  getFrameCount(): number {
    return this.frames.length;
  }

  getEarliestSimTimeSec(): number | null {
    return this.frames.length > 0 ? this.frames[0].simTimeSec : null;
  }

  /**
   * Returns the recorded snapshot closest to `currentSimTimeSec + offsetSec` for `offsetSec <= 0`.
   */
  getSnapshotAtOffsetSec(
    offsetSec: number,
    currentSimTimeSec: number
  ): TrackHistoryFrame | null {
    if (this.frames.length === 0 || !Number.isFinite(offsetSec)) return null;
    const clampedOffset = Math.max(-DEFAULT_HISTORY_WINDOW_SEC, Math.min(0, offsetSec));
    const targetSec = Math.max(0, currentSimTimeSec + clampedOffset);

    let lo = 0;
    let hi = this.frames.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.frames[mid].simTimeSec < targetSec) lo = mid + 1;
      else hi = mid;
    }

    const candidate = this.frames[lo];
    if (lo > 0) {
      const prev = this.frames[lo - 1];
      if (
        Math.abs(prev.simTimeSec - targetSec) <=
        Math.abs(candidate.simTimeSec - targetSec)
      ) {
        return prev;
      }
    }
    return candidate;
  }

  getTrackTrail(
    trackId: number,
    atSimTimeSec: number,
    windowSec = DEFAULT_TRAIL_WINDOW_SEC
  ): TrackTrailPoint[] {
    const list = this.trailsByTrack.get(trackId);
    if (!list || list.length === 0) return [];
    const minSec = atSimTimeSec - windowSec;
    return list.filter((p) => p.timeSec >= minSec && p.timeSec <= atSimTimeSec + 1e-4);
  }

  getAllTrackTrails(
    atSimTimeSec: number,
    windowSec = DEFAULT_TRAIL_WINDOW_SEC
  ): Record<number, TrackTrailPoint[]> {
    const out: Record<number, TrackTrailPoint[]> = {};
    for (const [trackId] of this.trailsByTrack.entries()) {
      const pts = this.getTrackTrail(trackId, atSimTimeSec, windowSec);
      if (pts.length > 0) out[trackId] = pts;
    }
    return out;
  }

  getTimelineEvents(minSec = -Infinity, maxSec = Infinity): TimelineTickEvent[] {
    return this.events.filter(
      (e) => e.simTimeSec >= minSec && e.simTimeSec <= maxSec
    );
  }

  getObjectTimelineEvents(entity: SingleSelectedEntity): TimelineTickEvent[] {
    if (entity.kind === "track") {
      return this.events.filter(
        (e) => e.trackId === entity.id || e.trackId === undefined
      );
    }
    if (entity.kind === "node") {
      return this.events.filter((e) =>
        e.label.toUpperCase().includes(entity.id.split("_")[0]) ||
        e.kind === "REGIME"
      );
    }
    return this.events.slice(-20);
  }
}
