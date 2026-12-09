import type { SelectableEntityKind, ToolDrawerId } from "@/types/v51";

export type TelemetryPanelId =
  | ToolDrawerId
  | "inspector"
  | "omnibar"
  | "hotkeys"
  | "notifications"
  | "legend";

export interface TelemetryEvent {
  type: "select" | "first-action" | "panel-open" | "alert-ack";
  timestampMs: number;
  detail: string;
  valueMs?: number;
}

export interface UxTelemetrySummary {
  sessionStartedAtMs: number;
  timeToSelectMs: number | null;
  timeToFirstActionMs: number | null;
  panelOpens: Record<TelemetryPanelId, number>;
  totalPanelOpens: number;
  alertAckLatenciesMs: number[];
  avgAlertAckLatencyMs: number | null;
  maxAlertAckLatencyMs: number | null;
  eventCount: number;
}

const MAX_TELEMETRY_EVENTS = 200;

function getNowMs(overrideMs?: number): number {
  if (typeof overrideMs === "number" && Number.isFinite(overrideMs)) {
    return overrideMs;
  }
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

function createInitialPanelOpens(): Record<TelemetryPanelId, number> {
  return {
    layers: 0,
    assets: 0,
    data: 0,
    analytics: 0,
    redteam: 0,
    inspector: 0,
    omnibar: 0,
    hotkeys: 0,
    notifications: 0,
    legend: 0,
  };
}

export class UxTelemetryTracker {
  private sessionStartedAtMs: number;
  private timeToSelectMs: number | null = null;
  private timeToFirstActionMs: number | null = null;
  private panelOpens: Record<TelemetryPanelId, number> = createInitialPanelOpens();
  private totalPanelOpens = 0;
  private alertAckLatenciesMs: number[] = [];
  private events: TelemetryEvent[] = [];

  constructor(startMs?: number) {
    this.sessionStartedAtMs = getNowMs(startMs);
  }

  startSession(nowMs?: number): void {
    this.reset(nowMs);
  }

  reset(nowMs?: number): void {
    this.sessionStartedAtMs = getNowMs(nowMs);
    this.timeToSelectMs = null;
    this.timeToFirstActionMs = null;
    this.panelOpens = createInitialPanelOpens();
    this.totalPanelOpens = 0;
    this.alertAckLatenciesMs = [];
    this.events = [];
  }

  private pushEvent(event: TelemetryEvent): void {
    this.events.push(event);
    if (this.events.length > MAX_TELEMETRY_EVENTS) {
      this.events.shift();
    }
  }

  recordSelect(entityKind: SelectableEntityKind | "multi", nowMs?: number): void {
    const ts = getNowMs(nowMs);
    const delta = Math.max(0, ts - this.sessionStartedAtMs);
    if (this.timeToSelectMs === null) {
      this.timeToSelectMs = delta;
    }
    this.pushEvent({
      type: "select",
      timestampMs: ts,
      detail: entityKind,
      valueMs: delta,
    });
  }

  recordFirstAction(actionName: string, nowMs?: number): void {
    const ts = getNowMs(nowMs);
    const delta = Math.max(0, ts - this.sessionStartedAtMs);
    if (this.timeToFirstActionMs === null) {
      this.timeToFirstActionMs = delta;
    }
    this.pushEvent({
      type: "first-action",
      timestampMs: ts,
      detail: actionName,
      valueMs: delta,
    });
  }

  recordPanelOpen(panelId: TelemetryPanelId, nowMs?: number): void {
    const ts = getNowMs(nowMs);
    this.panelOpens[panelId] = (this.panelOpens[panelId] ?? 0) + 1;
    this.totalPanelOpens += 1;
    this.pushEvent({
      type: "panel-open",
      timestampMs: ts,
      detail: panelId,
    });
  }

  recordAlertAck(appearedAtMs: number, nowMs?: number): void {
    const ts = getNowMs(nowMs);
    const latency = Math.max(0, ts - appearedAtMs);
    this.alertAckLatenciesMs.push(latency);
    this.pushEvent({
      type: "alert-ack",
      timestampMs: ts,
      detail: "ack",
      valueMs: latency,
    });
  }

  getEvents(): readonly TelemetryEvent[] {
    return this.events;
  }

  getSummary(): UxTelemetrySummary {
    const count = this.alertAckLatenciesMs.length;
    const avg =
      count > 0
        ? this.alertAckLatenciesMs.reduce((acc, v) => acc + v, 0) / count
        : null;
    const max = count > 0 ? Math.max(...this.alertAckLatenciesMs) : null;

    return {
      sessionStartedAtMs: this.sessionStartedAtMs,
      timeToSelectMs: this.timeToSelectMs,
      timeToFirstActionMs: this.timeToFirstActionMs,
      panelOpens: { ...this.panelOpens },
      totalPanelOpens: this.totalPanelOpens,
      alertAckLatenciesMs: [...this.alertAckLatenciesMs],
      avgAlertAckLatencyMs: avg,
      maxAlertAckLatencyMs: max,
      eventCount: this.events.length,
    };
  }

  exportJson(): string {
    return JSON.stringify(
      {
        summary: this.getSummary(),
        events: this.events,
      },
      null,
      2
    );
  }
}

export function createUxTelemetryTracker(startMs?: number): UxTelemetryTracker {
  return new UxTelemetryTracker(startMs);
}

export const uxTelemetry = new UxTelemetryTracker();

declare global {
  interface Window {
    __BHARAT_SHIELD_TELEMETRY__?: UxTelemetryTracker;
  }
}

if (typeof window !== "undefined") {
  window.__BHARAT_SHIELD_TELEMETRY__ = uxTelemetry;
}
