import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDefaultBatteryNodes } from "@/engine/tewaPolicy";
import type { FusedTrack, TrackTewaAssessment } from "@/types/v51";
import { EFFECTOR_HOTKEY_MAP, SENSOR_CATALOG } from "@/types/v51";
import { STRINGS, t, type StringKey } from "@/i18n/strings";
import {
  formatCountdownSec,
  formatDistanceM,
  formatHouseLabel,
  formatInr,
  formatInrCompact,
  formatIsoTimeUtc,
  formatNumberIn,
  formatPercent,
  formatSimOffsetSec,
  formatSpeedMps,
  formatTrackLabel,
  formatWgs84,
} from "@/utils/formatters";
import { createUxTelemetryTracker } from "@/utils/telemetry";
import { createC2Store, evaluateEffectorRoe } from "@/store/c2Store";

function makeTrack(overrides: Partial<FusedTrack> = {}): FusedTrack {
  return {
    id: 0,
    pos: { x: 800, y: 120, z: 0 },
    vel: { x: -45, y: -2, z: 0 },
    acc: { x: 0, y: 0, z: 0 },
    covariance: new Array(36).fill(0),
    uncertaintyRadiusM: 12,
    confirmedHits: 6,
    status: "CONFIRMED",
    snrDb: 24,
    rfDetected: true,
    eoirDetected: true,
    radarDetected: true,
    opticalBirdHint: false,
    iffConfirmed: false,
    jsDb: 0,
    laserEnergyNorm: 0,
    jamProgressNorm: 0,
    targetStatusObs: 0,
    lastMahalanobisSq: 0.4,
    lastUpdateAgeSec: 0,
    predictedPath: [],
    ...overrides,
  };
}

function makeTewa(
  trackId: number,
  cascadeScore: number,
  tCpaSeconds = 18
): TrackTewaAssessment {
  return {
    trackId,
    primaryThreatenedNode: "RADAR_XTAR3D",
    tCpaSeconds,
    dCpaMeters: 15,
    cascadeScore,
    cascadeRiskSummary: "Test cascade risk",
    recommendedEffector: "DIRECTED_ENERGY_HEL",
    predictedPk: 0.88,
    rangeFromC2M: 900,
    speedMps: 45,
    perNodeCpa: [],
  };
}

// --- WCAG 2.2 AA Contrast Math Helpers ---
interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseCssColor(raw: string): RgbaColor {
  const val = raw.trim();
  if (val.startsWith("#")) {
    const hex = val.slice(1);
    const full =
      hex.length === 3
        ? hex
            .split("")
            .map((c) => c + c)
            .join("")
        : hex;
    return {
      r: parseInt(full.slice(0, 2), 16),
      g: parseInt(full.slice(2, 4), 16),
      b: parseInt(full.slice(4, 6), 16),
      a: 1,
    };
  }
  const rgbaMatch = val.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i
  );
  if (!rgbaMatch) {
    throw new Error(`Unsupported CSS color format: ${raw}`);
  }
  return {
    r: Number(rgbaMatch[1]),
    g: Number(rgbaMatch[2]),
    b: Number(rgbaMatch[3]),
    a: rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1,
  };
}

function compositeOver(fg: RgbaColor, bg: RgbaColor): RgbaColor {
  const a = fg.a;
  return {
    r: a * fg.r + (1 - a) * bg.r,
    g: a * fg.g + (1 - a) * bg.g,
    b: a * fg.b + (1 - a) * bg.b,
    a: 1,
  };
}

function relativeLuminance(c: RgbaColor): number {
  const toLinear = (channel: number) => {
    const srgb = channel / 255;
    return srgb <= 0.04045
      ? srgb / 12.92
      : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };
  return (
    0.2126 * toLinear(c.r) + 0.7152 * toLinear(c.g) + 0.0722 * toLinear(c.b)
  );
}

function contrastRatio(fg: RgbaColor, bg: RgbaColor): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("v5.1 M1 Platform Foundation", () => {
  describe("c2Store — Selection, Jump Guard & Multi-Select", () => {
    it("auto-selects highest-threat track on initial telemetry and never jumps on re-ranking", () => {
      const store = createC2Store();
      const t0 = makeTrack({ id: 0 });
      const t1 = makeTrack({ id: 1, pos: { x: 500, y: 90, z: 40 } });

      store.getState().syncTelemetrySlice(
        {
          ready: true,
          tracks: [t0, t1],
          tewaByTrack: {
            0: makeTewa(0, 0.85, 14),
            1: makeTewa(1, 0.42, 26),
          },
        },
        1000
      );

      expect(store.getState().selectedEntity).toEqual({ kind: "track", id: 0 });
      expect(store.getState().selectionSource).toBe("auto");
      expect(store.getState().pendingTopThreat).toBeNull();

      // Track 1 overtakes Track 0 in cascadeScore -> selection stays on Track 0!
      store.getState().syncTelemetrySlice(
        {
          tracks: [t0, t1],
          tewaByTrack: {
            0: makeTewa(0, 0.5, 22),
            1: makeTewa(1, 0.95, 9),
          },
        },
        1250
      );

      expect(store.getState().selectedEntity).toEqual({ kind: "track", id: 0 });
      expect(store.getState().pendingTopThreat).toMatchObject({
        trackId: 1,
        label: "TRK-02",
      });

      // Operator explicitly accepts dock chip
      store.getState().acceptPendingTopThreat(1500);
      expect(store.getState().selectedEntity).toEqual({ kind: "track", id: 1 });
      expect(store.getState().selectionSource).toBe("manual");
      expect(store.getState().pendingTopThreat).toBeNull();
    });

    it("supports polymorphic selection and Shift multi-select toggle including sensor catalog lookup", () => {
      const store = createC2Store();
      const sensor = SENSOR_CATALOG[1];

      store.getState().toggleMultiSelectItem({ kind: "node", id: "RADAR_XTAR3D" });
      expect(store.getState().selectedEntity).toEqual({
        kind: "node",
        id: "RADAR_XTAR3D",
      });

      store.getState().toggleMultiSelectItem({ kind: "sensor", id: sensor.id });
      expect(store.getState().selectedEntity).toEqual({
        kind: "multi",
        items: [
          { kind: "node", id: "RADAR_XTAR3D" },
          { kind: "sensor", id: sensor.id },
        ],
      });

      // Toggle off node -> collapses cleanly back to full SensorDescriptor selection
      store.getState().toggleMultiSelectItem({ kind: "node", id: "RADAR_XTAR3D" });
      expect(store.getState().selectedEntity).toEqual({
        kind: "sensor",
        id: sensor.id,
        nodeId: sensor.nodeId,
        modality: sensor.modality,
      });

      // Toggle off sensor -> null
      store.getState().toggleMultiSelectItem({ kind: "sensor", id: sensor.id });
      expect(store.getState().selectedEntity).toBeNull();
    });
  });

  describe("c2Store — 4-Second Arm-Then-Confirm Effector & ROE Audit Trail", () => {
    it("maps 1..4 to Dazzle, HEL, VLS, CIWS and requires arm then confirm before firing", () => {
      expect(EFFECTOR_HOTKEY_MAP["1"]).toBe("OPTICAL_DAZZLE");
      expect(EFFECTOR_HOTKEY_MAP["2"]).toBe("DIRECTED_ENERGY_HEL");
      expect(EFFECTOR_HOTKEY_MAP["3"]).toBe("HARD_KILL_VLS_MISSILE");
      expect(EFFECTOR_HOTKEY_MAP["4"]).toBe("HARD_KILL_35MM_CIWS");
      expect(EFFECTOR_HOTKEY_MAP["5"]).toBe("SOFT_KILL_EW_JAM");

      const store = createC2Store();
      const track = makeTrack({ id: 0, pos: { x: 900, y: 100, z: 0 } });
      store.getState().syncTelemetrySlice({ ready: true, tracks: [track] }, 1000);

      let engagedCalls = 0;
      const armRes = store.getState().armEffector("DIRECTED_ENERGY_HEL", 0, 2000);
      expect(armRes.armed).toBe(true);
      expect(engagedCalls).toBe(0);
      expect(store.getState().armedEffector).toMatchObject({
        effector: "DIRECTED_ENERGY_HEL",
        trackId: 0,
        remainingMs: 4000,
      });

      // 10 Hz countdown tick 1500ms later
      store.getState().syncCountdownSlice({ simTimeSec: 3.5 }, 3500);
      expect(store.getState().countdown.armedRemainingMs).toBe(2500);
      expect(engagedCalls).toBe(0);

      // Confirm within 4s window
      const confirmRes = store.getState().confirmArmedEffector((tid, eff) => {
        engagedCalls += 1;
        expect(tid).toBe(0);
        expect(eff).toBe("DIRECTED_ENERGY_HEL");
        return { authorized: true, reason: "AUTHORIZED: Cleared to engage" };
      }, 4000);

      expect(confirmRes.authorized).toBe(true);
      expect(engagedCalls).toBe(1);
      expect(store.getState().armedEffector).toBeNull();
      expect(store.getState().auditTrail.map((a) => a.action)).toEqual([
        "ARM",
        "CONFIRM",
      ]);
    });

    it("disarms on 4s timeout and on Esc layer-peel", () => {
      const store = createC2Store();
      const track = makeTrack({ id: 0, pos: { x: 900, y: 100, z: 0 } });
      store.getState().syncTelemetrySlice({ ready: true, tracks: [track] }, 1000);

      store.getState().armEffector("OPTICAL_DAZZLE", 0, 2000);
      store.getState().syncCountdownSlice({ simTimeSec: 6.1 }, 6001);
      expect(store.getState().armedEffector).toBeNull();
      expect(store.getState().auditTrail.at(-1)?.action).toBe("DISARM");

      // Re-arm and disarm via handleEscape
      store.getState().armEffector("OPTICAL_DAZZLE", 0, 7000);
      const handled = store.getState().handleEscape(7500);
      expect(handled).toBe(true);
      expect(store.getState().armedEffector).toBeNull();
      expect(store.getState().auditTrail.at(-1)?.action).toBe("DISARM");
    });

    it("never arms ROE-vetoed tracks and auto-disarms if an ROE veto triggers mid-arm", () => {
      const store = createC2Store();
      const nodes = createDefaultBatteryNodes();

      // Tentative track (<3 hits) cannot arm
      const tentative = makeTrack({ id: 0, confirmedHits: 2 });
      const roeTentative = evaluateEffectorRoe({
        track: tentative,
        effector: "DIRECTED_ENERGY_HEL",
        nodes,
      });
      expect(roeTentative.authorized).toBe(false);

      store.getState().syncTelemetrySlice({ ready: true, tracks: [tentative] }, 1000);
      const vetoArm = store.getState().armEffector("DIRECTED_ENERGY_HEL", 0, 1100);
      expect(vetoArm.armed).toBe(false);
      expect(store.getState().armedEffector).toBeNull();
      expect(store.getState().roeVetoNotice?.reason).toContain("ROE_LOCK");
      expect(store.getState().auditTrail.at(-1)?.action).toBe("ROE_VETO");

      // Valid track arms CIWS, then civilian house enters ballistic backstop mid-arm -> AUTO_DISARM
      const validTrack = makeTrack({ id: 1, pos: { x: 600, y: 80, z: 0 } });
      store.getState().syncTelemetrySlice({ tracks: [validTrack] }, 2000);
      store.getState().selectEntity({ kind: "track", id: 1 }, "manual", 2000);

      const armCiws = store.getState().armEffector("HARD_KILL_35MM_CIWS", 1, 2100);
      expect(armCiws.armed).toBe(true);

      store.getState().syncTelemetrySlice(
        {
          tracks: [validTrack],
          forecast: {
            ...store.getState().telemetry.forecast,
            collateralHouseId: 3,
          },
        },
        2350
      );

      expect(store.getState().armedEffector).toBeNull();
      expect(store.getState().auditTrail.at(-1)?.action).toBe("AUTO_DISARM");
      expect(store.getState().activeToasts.some((toast) => toast.tier === "warning")).toBe(
        true
      );
    });
  });

  describe("c2Store — 3-Tier Notifications, Timeline, Drawers, Perf & Staleness", () => {
    it("coalesces matching notifications and rate-limits critical callouts to <= 1 per 3s", () => {
      const store = createC2Store();

      const c1 = store.getState().pushNotification(
        {
          tier: "critical",
          title: "Breach Imminent",
          message: "TRK-01 breach in 4s",
          sourceKey: "breach-0",
        },
        1000
      );
      expect(store.getState().activeCriticalCallout?.id).toBe(c1.id);

      // Same sourceKey coalesces
      store.getState().pushNotification(
        {
          tier: "critical",
          title: "Breach Imminent",
          message: "TRK-01 breach in 3s",
          sourceKey: "breach-0",
        },
        2000
      );
      expect(store.getState().activeCriticalCallout?.coalescedCount).toBe(2);

      // Different sourceKey within 3s window does NOT replace activeCriticalCallout
      store.getState().pushNotification(
        {
          tier: "critical",
          title: "Second Breach",
          message: "TRK-02 breach in 5s",
          sourceKey: "breach-1",
        },
        2500
      );
      expect(store.getState().activeCriticalCallout?.sourceKey).toBe("breach-0");
      expect(store.getState().notificationHistory.length).toBe(2);

      // Past 3s window (>= 4000ms), new critical replaces activeCriticalCallout
      store.getState().pushNotification(
        {
          tier: "critical",
          title: "Third Breach",
          message: "TRK-03 breach in 2s",
          sourceKey: "breach-2",
        },
        4100
      );
      expect(store.getState().activeCriticalCallout?.sourceKey).toBe("breach-2");

      // Warning (6s) and Info (4s) expiration
      store.getState().pushNotification(
        {
          tier: "warning",
          title: "Stale Feed",
          message: "Met delayed",
          sourceKey: "stale-met",
        },
        5000
      );
      store.getState().pushNotification(
        {
          tier: "info",
          title: "Wave Clear",
          message: "Wave 1 complete",
          sourceKey: "wave-1",
        },
        5000
      );
      expect(store.getState().activeToasts.length).toBe(2);

      store.getState().pruneExpiredToasts(9500); // +4.5s: info expired, warning remains
      expect(store.getState().activeToasts.map((toast) => toast.tier)).toEqual([
        "warning",
      ]);

      store.getState().pruneExpiredToasts(11500); // +6.5s: warning expired
      expect(store.getState().activeToasts.length).toBe(0);
      expect(store.getState().notificationHistory.length).toBeGreaterThanOrEqual(5);
      expect(() => JSON.parse(store.getState().exportNotificationsJson())).not.toThrow();
    });

    it("clamps bidirectional timeline [-60, +15], tracks stale sources past 2x interval, and manages perf tiers", () => {
      const store = createC2Store();

      store.getState().setTimelineOffsetSec(-90);
      expect(store.getState().timelineOffsetSec).toBe(-60);
      expect(store.getState().timelineMode).toBe("HISTORICAL");

      store.getState().setTimelineOffsetSec(42);
      expect(store.getState().timelineOffsetSec).toBe(15);
      expect(store.getState().timelineMode).toBe("PREDICTED");

      store.getState().returnToLive();
      expect(store.getState().timelineOffsetSec).toBe(0);
      expect(store.getState().timelineMode).toBe("LIVE");

      // Single-open drawer + escape peel
      store.getState().toggleDrawer("layers");
      expect(store.getState().activeDrawer).toBe("layers");
      store.getState().toggleDrawer("assets");
      expect(store.getState().activeDrawer).toBe("assets");
      expect(store.getState().handleEscape()).toBe(true);
      expect(store.getState().activeDrawer).toBeNull();

      // Perf degradation ladder
      store.getState().setPerfState(4, 28);
      expect(store.getState().perf).toMatchObject({
        tier: 4,
        particleBudget: 512,
        ghostSamplingStep: 2,
        pipFpsCap: 15,
        degraded: true,
      });

      // Staleness > 2x expectedIntervalMs (adsb-iff expected = 15000ms -> stale > 30000ms)
      const baseTime = 100_000;
      store.getState().markSourceUpdated("adsb-iff", "LIVE", baseTime);
      store.getState().refreshStaleness(baseTime + 31_000);
      expect(store.getState().health.sources["adsb-iff"].isStale).toBe(true);
      expect(store.getState().health.sources["adsb-iff"].status).toBe("STALE");
    });
  });

  describe("formatters, i18n strings & telemetry", () => {
    it("formats Indian numbering (en-IN), coordinates, distances, and time offsets", () => {
      expect(formatInr(12000000)).toBe("₹1,20,00,000");
      expect(formatInrCompact(12000000)).toBe("₹1.20 Cr");
      expect(formatInrCompact(450000)).toBe("₹4.5 L");
      expect(formatInrCompact(45000)).toBe("₹45.0 k");
      expect(formatInrCompact(400)).toBe("₹400");
      expect(formatNumberIn(125000)).toBe("1,25,000");
      expect(formatPercent(0.905, 1)).toBe("90.5%");
      expect(formatDistanceM(840)).toBe("840 m");
      expect(formatDistanceM(2450)).toBe("2.45 km");
      expect(formatSpeedMps(58.23)).toBe("58.2 m/s");
      expect(formatCountdownSec(8.54)).toBe("8.5 s");
      expect(formatSimOffsetSec(0)).toBe("NOW");
      expect(formatSimOffsetSec(-15)).toBe("-15.0s");
      expect(formatSimOffsetSec(10)).toBe("+10.0s");
      expect(formatIsoTimeUtc("2026-12-09T04:30:05Z")).toBe("04:30:05Z");
      expect(formatIsoTimeUtc("invalid")).toBe("--");
      expect(formatWgs84(21.2514, 81.6296)).toBe("21.2514°N, 81.6296°E");
      expect(formatTrackLabel(0)).toBe("TRK-01");
      expect(formatHouseLabel(3)).toBe("HOUSE-03");
    });

    it("resolves all i18n keys cleanly for en-IN and Devanagari hi with interpolation", () => {
      const keys = Object.keys(STRINGS["en-IN"]) as StringKey[];
      expect(keys.length).toBeGreaterThan(40);
      for (const key of keys) {
        expect(STRINGS["en-IN"][key].length).toBeGreaterThan(0);
        expect(STRINGS.hi[key].length).toBeGreaterThan(0);
      }

      expect(t("inspector.newTopThreat", { label: "TRK-02" }, "en-IN")).toBe(
        "New top threat: TRK-02"
      );
      expect(t("inspector.newTopThreat", { label: "TRK-02" }, "hi")).toContain(
        "TRK-02"
      );
    });

    it("records UX telemetry metrics accurately", () => {
      const tracker = createUxTelemetryTracker(1000);
      tracker.recordSelect("track", 1450);
      tracker.recordSelect("node", 2000); // timeToSelect stays latched to first select
      tracker.recordFirstAction("arm:OPTICAL_DAZZLE", 3200);
      tracker.recordPanelOpen("layers", 3500);
      tracker.recordPanelOpen("layers", 3600);
      tracker.recordAlertAck(3000, 4200);

      const summary = tracker.getSummary();
      expect(summary.timeToSelectMs).toBe(450);
      expect(summary.timeToFirstActionMs).toBe(2200);
      expect(summary.panelOpens.layers).toBe(2);
      expect(summary.totalPanelOpens).toBe(2);
      expect(summary.avgAlertAckLatencyMs).toBe(1200);
      expect(summary.maxAlertAckLatencyMs).toBe(1200);
      expect(() => JSON.parse(tracker.exportJson())).not.toThrow();
    });
  });

  describe("WCAG 2.2 AA Contrast Audit on src/styles/tokens.css", () => {
    it("guarantees >= 4.5:1 contrast for text and semantic tokens even over worst-case FLIR #FFF5B8 / #FFFFFF", () => {
      const cssPath = path.resolve(process.cwd(), "src/styles/tokens.css");
      const css = fs.readFileSync(cssPath, "utf8");

      const extractVar = (name: string): RgbaColor => {
        const match = css.match(new RegExp(`${name}:\\s*([^;]+);`));
        if (!match) {
          throw new Error(`Missing CSS token ${name} in tokens.css`);
        }
        return parseCssColor(match[1]);
      };

      const bgCanvas = extractVar("--bg-canvas");
      const surfaceRail = extractVar("--surface-rail");
      const surfaceCard = extractVar("--surface-card");
      const surfacePopover = extractVar("--surface-popover");
      const surfaceHover = extractVar("--surface-hover");

      const textPrimary = extractVar("--text-primary");
      const textSecondary = extractVar("--text-secondary");
      const textTertiary = extractVar("--text-tertiary");
      const textMuted = extractVar("--text-muted");

      const semanticTexts = [
        extractVar("--accent-hostile-text"),
        extractVar("--accent-civil-text"),
        extractVar("--accent-predict-text"),
        extractVar("--accent-caution-text"),
        extractVar("--accent-unknown-text"),
      ];
      const borderActive = extractVar("--border-active");

      const backdrops = [
        bgCanvas,
        parseCssColor("#FFF5B8"), // Worst-case FLIR hot peak
        parseCssColor("#FFFFFF"), // Worst-case bloom-saturated FLIR peak
      ];

      for (const backdrop of backdrops) {
        for (const surface of [surfaceRail, surfaceCard, surfacePopover]) {
          const effBg = compositeOver(surface, backdrop);
          expect(contrastRatio(textPrimary, effBg)).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(textSecondary, effBg)).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(textTertiary, effBg)).toBeGreaterThanOrEqual(4.5);
          for (const sem of semanticTexts) {
            expect(contrastRatio(sem, effBg)).toBeGreaterThanOrEqual(4.5);
          }
          expect(contrastRatio(borderActive, effBg)).toBeGreaterThanOrEqual(3.0);
        }
      }

      // Hover surface requires >= 4.5:1 for primary & secondary text
      expect(contrastRatio(textPrimary, surfaceHover)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(textSecondary, surfaceHover)).toBeGreaterThanOrEqual(4.5);

      // Muted text (#738091) >= 4.5:1 on solid --bg-canvas (#111418)
      expect(contrastRatio(textMuted, bgCanvas)).toBeGreaterThanOrEqual(4.5);
    });
  });

  describe("M1 Store & ROE Hardening Regressions", () => {
    it("detects CPA tie-breaker inversions and respects operatorClearedSelection", () => {
      const store = createC2Store();
      const t0 = makeTrack({ id: 0 });
      const t1 = makeTrack({ id: 1 });

      store.getState().syncTelemetrySlice(
        {
          ready: true,
          tracks: [t0, t1],
          tewaByTrack: {
            0: makeTewa(0, 0.85, 20),
            1: makeTewa(1, 0.4, 25),
          },
        },
        1000
      );
      expect(store.getState().selectedEntity).toEqual({ kind: "track", id: 0 });

      // Equal cascadeScore, faster tCpaSeconds -> flags pendingTopThreat without jumping
      store.getState().syncTelemetrySlice(
        {
          tracks: [t0, t1],
          tewaByTrack: {
            0: makeTewa(0, 0.85, 20),
            1: makeTewa(1, 0.85, 8),
          },
        },
        1250
      );
      expect(store.getState().selectedEntity).toEqual({ kind: "track", id: 0 });
      expect(store.getState().pendingTopThreat?.trackId).toBe(1);

      // Operator clears selection manually -> stays null on subsequent telemetry syncs
      store.getState().selectEntity(null, "manual", 1500);
      store.getState().syncTelemetrySlice(
        {
          tracks: [t0, t1],
          tewaByTrack: {
            0: makeTewa(0, 0.85, 20),
            1: makeTewa(1, 0.85, 8),
          },
        },
        1750
      );
      expect(store.getState().selectedEntity).toBeNull();
      expect(store.getState().pendingTopThreat?.trackId).toBe(1);
    });

    it("clears prior armedEffector and countdown.armedRemainingMs on failed re-arm, and rejects NaN inputs", () => {
      const store = createC2Store();
      const nodes = createDefaultBatteryNodes();
      nodes.EOIR_HEL_MSU.hp = 0; // HEL offline -> ROE veto
      const t0 = makeTrack({ id: 0, pos: { x: 400, y: 120, z: 0 } });

      store.getState().syncTelemetrySlice(
        {
          ready: true,
          nodes,
          tracks: [t0],
          tewaByTrack: { 0: makeTewa(0, 0.9, 10) },
        },
        1000
      );

      expect(store.getState().armEffector("HARD_KILL_VLS_MISSILE", 0, 2000).armed).toBe(true);
      expect(store.getState().countdown.armedRemainingMs).toBe(4000);

      const vetoed = store.getState().armEffector("DIRECTED_ENERGY_HEL", 0, 2200);
      expect(vetoed.armed).toBe(false);
      expect(store.getState().armedEffector).toBeNull();
      expect(store.getState().countdown.armedRemainingMs).toBe(0);

      // NaN coordinate and NaN timeline offset guards
      const nanRoe = evaluateEffectorRoe({
        track: makeTrack({ pos: { x: Number.NaN, y: 100, z: 0 } }),
        effector: "OPTICAL_DAZZLE",
        nodes: createDefaultBatteryNodes(),
      });
      expect(nanRoe.authorized).toBe(false);

      store.getState().setTimelineOffsetSec(-15);
      store.getState().setTimelineOffsetSec(Number.NaN);
      expect(store.getState().timelineOffsetSec).toBe(-15);
    });

    it("evaluates CIWS collateral backstop per-track without cross-track false veto", () => {
      const nodes = createDefaultBatteryNodes();
      const ciwsPos = nodes.CIWS_35MM_GUN.pos;
      const clearTrack = makeTrack({
        id: 1,
        pos: { x: ciwsPos.x - 400, y: 120, z: ciwsPos.z - 400 },
        vel: { x: 20, y: 0, z: 20 },
      });

      const res = evaluateEffectorRoe({
        track: clearTrack,
        effector: "HARD_KILL_35MM_CIWS",
        nodes,
        forecast: {
          unmitigatedCoverageLossPct: 40,
          earliestBreachSeconds: 8,
          predictedBreachNodeId: "RADAR_XTAR3D",
          breachProbability: 0.7,
          terrainMaskEtaSeconds: 99,
          collateralHouseId: 0, // Another track triggered HOUSE-00, must not veto Track 1
          recommendedEngageWindowS: [0, 15],
        },
      });
      expect(res.authorized).toBe(true);
    });
  });
});

