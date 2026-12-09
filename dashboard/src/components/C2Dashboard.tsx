"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Callout, Button } from "@blueprintjs/core";
import { audioEngine } from "@/engine/audioEngine";
import {
  BattlefieldSimulation,
  type TrackSensorEvidenceRow,
} from "@/engine/battlefieldSim";
import { generateCotXml, generateGeoJson } from "@/engine/cotExporter";
import {
  buildDeterministicC2Brief,
  buildDeterministicTriageBrief,
  classifyEdgeDoctrine,
} from "@/engine/fallbackPredictor";
import {
  SensorCsvRowSchema,
  ScenarioEditPlanSchema,
  type AssessApiResponse,
  type ClassifyResponse,
  type DroneRfPolarRow,
  type EffectorAction,
  type EnvironmentFeed,
  type NodeId,
  type SensorCsvRow,
  type TriageDecision,
} from "@/engine/schemas";
import type { ScenarioId } from "@/engine/scenarios";
import { loadShieldKernel } from "@/engine/wasmKernel";
import { parseDroneRfCsvText } from "./DataIngestModal";
import { FutureScrubber } from "./FutureScrubber";
import { TacticalArena, type LayerOpacityState } from "./TacticalArena";
import { getAffiliationForTrack } from "./MilStd2525d";
import { ModeStrip } from "./chrome/ModeStrip";
import { TopNavbar } from "./chrome/TopNavbar";
import { ToolRail } from "./chrome/ToolRail";
import { LayersDrawer } from "./drawers/LayersDrawer";
import { AssetsDrawer } from "./drawers/AssetsDrawer";
import { DataDrawer } from "./drawers/DataDrawer";
import { AnalyticsDrawer } from "./drawers/AnalyticsDrawer";
import { RedTeamDrawer } from "./drawers/RedTeamDrawer";
import { EntityInspector } from "./inspector/EntityInspector";
import { OmnibarModal } from "./overlays/OmnibarModal";
import { ContextMenuOverlay } from "./overlays/ContextMenuOverlay";
import { MapLegend } from "./overlays/MapLegend";
import { NotificationLayer } from "./overlays/NotificationLayer";
import { HotkeysDialog } from "./overlays/HotkeysDialog";
import { PipPodOverlay } from "./overlays/PipPodOverlay";
import { TacticalSummaryTable } from "./overlays/TacticalSummaryTable";
import { WebGlRecoveryBanner } from "./overlays/WebGlRecoveryBanner";
import { HoverTooltipOverlay } from "./overlays/HoverTooltipOverlay";
import { useC2Store } from "@/store/c2Store";
import {
  EFFECTOR_HOTKEY_MAP,
  type ArmableEffectorKey,
  type FusedTrack,
  type SingleSelectedEntity,
  type TacticalArenaSnapshotV51,
  type TelemetrySlice,
  type TimelineTickEvent,
  type TrackCountdownSnapshot,
  type TrackTewaAssessment,
  type Vec3,
} from "@/types/v51";
import type { PilotFlightInput } from "@/engine/wasmKernel";
import { formatTrackLabel } from "@/utils/formatters";

const NODE_LIST: NodeId[] = [
  "RADAR_XTAR3D",
  "EOIR_HEL_MSU",
  "ESM_RF_JAMMER",
  "VLS_SKYKNIGHT",
  "CIWS_35MM_GUN",
  "C2_SKYMASTER",
];

const PILOT_KEY_INPUT: Record<
  string,
  { axis: keyof PilotFlightInput; value: number }
> = {
  KeyW: { axis: "throttle", value: 1 },
  KeyS: { axis: "throttle", value: -1 },
  KeyA: { axis: "turn", value: -1 },
  KeyD: { axis: "turn", value: 1 },
  KeyQ: { axis: "climb", value: -1 },
  KeyE: { axis: "climb", value: 1 },
};

function pilotInputFromKeys(keys: Set<string>): PilotFlightInput {
  return {
    throttle: Number(keys.has("KeyW")) - Number(keys.has("KeyS")),
    turn: Number(keys.has("KeyD")) - Number(keys.has("KeyA")),
    climb: Number(keys.has("KeyE")) - Number(keys.has("KeyQ")),
  };
}

function getPilotFlightStatus(
  sim: BattlefieldSimulation,
  targetId: number
): { speedMps: number; altitudeM: number } | null {
  const target = sim.getTruthBda().find((truth) => truth.idx === targetId);
  if (!target) return null;
  return {
    speedMps: Math.hypot(target.vel.x, target.vel.y, target.vel.z),
    altitudeM: target.pos.y,
  };
}

export function C2Dashboard() {
  const simRef = useRef<BattlefieldSimulation | null>(null);
  const arenaSnapshotRef = useRef<TacticalArenaSnapshotV51 | null>(null);
  const triageCalledRef = useRef<Set<number>>(new Set());
  const assessCalledRef = useRef<Set<number>>(new Set());
  const waveCountdownRef = useRef<number | null>(null);
  const pilotedTrackIdRef = useRef<number | null>(null);
  const pressedPilotKeysRef = useRef<Set<string>>(new Set());
  const urgentAlertedTrackIdRef = useRef<number | null>(null);
  const compactViewportRef = useRef(false);
  const autoMinimizedPipRef = useRef(false);

  const selectedEntity = useC2Store((s) => s.selectedEntity);
  const activeDrawer = useC2Store((s) => s.activeDrawer);
  const telemetry = useC2Store((s) => s.telemetry);
  const layers = useC2Store((s) => s.layers);
  const timelineOffsetSec = useC2Store((s) => s.timelineOffsetSec);
  const timelineMode = useC2Store((s) => s.timelineMode);
  const pip = useC2Store((s) => s.pip);
  const opticalMode = useC2Store((s) => s.opticalMode);
  const cameraPov = useC2Store((s) => s.cameraPov);
  const timeOfDay = useC2Store((s) => s.timeOfDay);
  const paused = useC2Store((s) => s.paused);
  const timeScale = useC2Store((s) => s.timeScale);
  const perf = useC2Store((s) => s.perf);
  const edgeOnly = useC2Store((s) => s.health.edgeOnly);
  const highlightedSensor = useC2Store((s) => s.highlightedSensor);
  const armedEffector = useC2Store((s) => s.armedEffector);
  const auditTrail = useC2Store((s) => s.auditTrail);
  const ai = useC2Store((s) => s.ai);

  const selectEntity = useC2Store((s) => s.selectEntity);
  const toggleMultiSelectItem = useC2Store((s) => s.toggleMultiSelectItem);
  const toggleDrawer = useC2Store((s) => s.toggleDrawer);
  const setOmnibarOpen = useC2Store((s) => s.setOmnibarOpen);
  const setHotkeysOpen = useC2Store((s) => s.setHotkeysOpen);
  const handleEscape = useC2Store((s) => s.handleEscape);
  const armEffector = useC2Store((s) => s.armEffector);
  const confirmArmedEffector = useC2Store((s) => s.confirmArmedEffector);
  const setTimelineOffsetSec = useC2Store((s) => s.setTimelineOffsetSec);
  const returnToLive = useC2Store((s) => s.returnToLive);
  const setPaused = useC2Store((s) => s.setPaused);
  const setCameraPov = useC2Store((s) => s.setCameraPov);
  const [evidenceRows, setEvidenceRows] = useState<TrackSensorEvidenceRow[]>([]);
  const [objectEvents, setObjectEvents] = useState<TimelineTickEvent[]>([]);
  const [pilotedTrackId, setPilotedTrackId] = useState<number | null>(null);
  const [pilotFlightStatus, setPilotFlightStatus] = useState<{
    speedMps: number;
    altitudeM: number;
  } | null>(null);
  const setPipMode = useC2Store((s) => s.setPipMode);
  const setPipMinimized = useC2Store((s) => s.setPipMinimized);
  const toggleAudioMuted = useC2Store((s) => s.toggleAudioMuted);
  const toggleLayer = useC2Store((s) => s.toggleLayer);
  const setHoverEntity = useC2Store((s) => s.setHoverEntity);
  const openContextMenu = useC2Store((s) => s.openContextMenu);
  const setWebglContextLost = useC2Store((s) => s.setWebglContextLost);
  const setPerfState = useC2Store((s) => s.setPerfState);
  const pushNotification = useC2Store((s) => s.pushNotification);
  const pruneExpiredToasts = useC2Store((s) => s.pruneExpiredToasts);
  const markSourceUpdated = useC2Store((s) => s.markSourceUpdated);
  const markSourceError = useC2Store((s) => s.markSourceError);
  const setKernelError = useC2Store((s) => s.setKernelError);
  const setPanelError = useC2Store((s) => s.setPanelError);
  const syncCountdownSlice = useC2Store((s) => s.syncCountdownSlice);
  const syncTelemetrySlice = useC2Store((s) => s.syncTelemetrySlice);
  const updateAiSlice = useC2Store((s) => s.updateAiSlice);
  const recordAuditEntry = useC2Store((s) => s.recordAuditEntry);

  const applyPilotKeyInput = useCallback(() => {
    simRef.current?.setPilotInput(pilotInputFromKeys(pressedPilotKeysRef.current));
  }, []);

  const clearPilotKeyInput = useCallback(() => {
    pressedPilotKeysRef.current.clear();
    simRef.current?.setPilotInput({ throttle: 0, turn: 0, climb: 0 });
  }, []);

  const stopPiloting = useCallback(
    (outcome?: "neutralized" | "destroyed") => {
      const targetIdx = pilotedTrackIdRef.current;
      if (targetIdx === null) return;
      simRef.current?.stopPiloting();
      pilotedTrackIdRef.current = null;
      pressedPilotKeysRef.current.clear();
      setPilotedTrackId(null);
      setPilotFlightStatus(null);
      if (outcome) {
        pushNotification({
          tier: "info",
          title:
            outcome === "destroyed"
              ? "Hostile Drone Neutralized"
              : "Pilot Link Lost",
          message:
            outcome === "destroyed"
              ? `${formatTrackLabel(targetIdx)} was destroyed by the active defense simulation.`
              : `${formatTrackLabel(targetIdx)} entered EW fail-safe; pilot controls ended.`,
          sourceKey: `pilot-outcome-${targetIdx}-${outcome}`,
          entityRef: { kind: "track", id: targetIdx },
        });
      }
    },
    [pushNotification]
  );

  const startPiloting = useCallback(
    (targetIdx: number) => {
      const sim = simRef.current;
      if (!sim?.startPiloting(targetIdx)) {
        pushNotification({
          tier: "warning",
          title: "Pilot Unavailable",
          message: "Select an active hostile drone before starting pilot mode.",
          sourceKey: `pilot-unavailable-${targetIdx}`,
          entityRef: { kind: "track", id: targetIdx },
        });
        return;
      }

      pressedPilotKeysRef.current.clear();
      pilotedTrackIdRef.current = targetIdx;
      setPilotedTrackId(targetIdx);
      setPilotFlightStatus(getPilotFlightStatus(sim, targetIdx));
      setPaused(false);
      returnToLive();
      useC2Store.getState().closeDrawer();
      pushNotification({
        tier: "info",
        title: "Hostile Drone Pilot Active",
        message: `${formatTrackLabel(targetIdx)} is under pilot input. Sensors and defenses remain active.`,
        sourceKey: `pilot-start-${targetIdx}`,
        entityRef: { kind: "track", id: targetIdx },
      });
    },
    [pushNotification, returnToLive, setPaused]
  );

  const [layerOpacity, setLayerOpacity] = useState<LayerOpacityState>({
    viewshed: 1,
    particles: 1,
    ghostFutures: 1,
  });
  const [activeMctsPreviewBranch, setActiveMctsPreviewBranch] = useState<
    number | null
  >(null);
  const [cameraResetNonce, setCameraResetNonce] = useState(0);
  const [flyToTarget, setFlyToTarget] = useState<{
    pos: Vec3;
    nonce: number;
  } | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [degradedSensors, setDegradedSensors] = useState<NodeId[]>([]);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [narrowViewport, setNarrowViewport] = useState(false);

  const pausedRef = useRef(paused);
  const timeScaleRef = useRef(timeScale);
  const edgeOnlyRef = useRef(edgeOnly);
  const timelineOffsetRef = useRef(timelineOffsetSec);
  const timelineModeRef = useRef(timelineMode);
  const highlightedSensorRef = useRef(highlightedSensor);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);
  useEffect(() => {
    timeScaleRef.current = timeScale;
  }, [timeScale]);
  useEffect(() => {
    edgeOnlyRef.current = edgeOnly;
  }, [edgeOnly]);
  useEffect(() => {
    timelineOffsetRef.current = timelineOffsetSec;
  }, [timelineOffsetSec]);
  useEffect(() => {
    timelineModeRef.current = timelineMode;
  }, [timelineMode]);
  useEffect(() => {
    highlightedSensorRef.current = highlightedSensor;
  }, [highlightedSensor]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const updateRm = () => setReducedMotion(Boolean(mq?.matches));
    updateRm();
    mq?.addEventListener?.("change", updateRm);

    const onResize = () => {
      const w = window.innerWidth;
      setNarrowViewport(w < 1024);
      const compactViewport = w >= 1024 && w < 1366;
      if (compactViewport === compactViewportRef.current) return;

      compactViewportRef.current = compactViewport;
      if (compactViewport) {
        if (!useC2Store.getState().pip.minimized) {
          autoMinimizedPipRef.current = true;
          setPipMinimized(true);
        }
      } else if (autoMinimizedPipRef.current) {
        autoMinimizedPipRef.current = false;
        setPipMinimized(false);
      }
    };
    onResize();
    window.addEventListener("resize", onResize);

    return () => {
      mq?.removeEventListener?.("change", updateRm);
      window.removeEventListener("resize", onResize);
    };
  }, [setPipMinimized]);

  const buildSnapshotFromSim = useCallback(
    (sim: BattlefieldSimulation): TacticalArenaSnapshotV51 => {
      const offset = timelineOffsetRef.current;
      const mode = timelineModeRef.current;
      const liveTime = sim.getSimTimeSec();

      if (offset < -0.05) {
        const hist = sim.getSnapshotAtOffsetSec(offset);
        if (hist) {
          const histNodes = Object.fromEntries(
            hist.nodes.map((n) => [n.id, n])
          ) as TelemetrySlice["nodes"];
          const histTewa: Record<number, TrackTewaAssessment> = {};
          for (const tr of hist.tracks) {
            const tewa = sim.getTewa(tr.id);
            if (tewa) histTewa[tr.id] = tewa;
          }
          return {
            simTimeSec: hist.simTimeSec,
            nodes: histNodes,
            extraNodes: [],
            tracks: hist.tracks,
            tewaByTrack: histTewa,
            forecast: sim.getBatteryForecast(),
            particles: sim.getParticles(),
            conformal: sim.getConformal(),
            mctsPlan: sim.getMctsPlan(),
            shadowWhatIf: sim.getShadowWhatIf(),
            interceptors: hist.interceptors,
            truthBda: sim.getTruthBda(),
            visualEffects: sim.getVisualEffects(),
            activeLaserTargetIdx: sim.getActiveLaserTargetIdx(),
            activeJammerTargetIdx: sim.getActiveJammerTargetIdx(),
            timelineMode: mode,
            timelineOffsetSec: offset,
            trailsByTrack: sim.getAllTrackTrails(hist.simTimeSec, 30),
            highlightedSensorNodeId: highlightedSensorRef.current?.nodeId ?? null,
          };
        }
      }

      const tracks = sim.getTracks();
      const tewaByTrack: Record<number, TrackTewaAssessment> = {};
      for (const trk of tracks) {
        const tewa = sim.getTewa(trk.id);
        if (tewa) tewaByTrack[trk.id] = tewa;
      }

      return {
        simTimeSec: liveTime,
        nodes: sim.getNodes(),
        extraNodes: sim.getExtraNodes(),
        tracks,
        tewaByTrack,
        forecast: sim.getBatteryForecast(),
        particles: sim.getParticles(),
        conformal: sim.getConformal(),
        mctsPlan: sim.getMctsPlan(),
        shadowWhatIf: sim.getShadowWhatIf(),
        interceptors: sim.getInterceptors(),
        truthBda: sim.getTruthBda(),
        visualEffects: sim.getVisualEffects(),
        activeLaserTargetIdx: sim.getActiveLaserTargetIdx(),
        activeJammerTargetIdx: sim.getActiveJammerTargetIdx(),
        timelineMode: mode,
        timelineOffsetSec: offset,
        trailsByTrack: sim.getAllTrackTrails(liveTime, 30),
        highlightedSensorNodeId: highlightedSensorRef.current?.nodeId ?? null,
      };
    },
    []
  );

  const sync4HzFromSim = useCallback(
    (sim: BattlefieldSimulation) => {
      const tracks = sim.getTracks();
      const tewaByTrack: Record<number, TrackTewaAssessment> = {};
      const rlRecByTrack: Record<
        number,
        { action: EffectorAction; ucbScore: number; roeBlocked: EffectorAction[] }
      > = {};

      for (const trk of tracks) {
        const tewa = sim.getTewa(trk.id);
        if (tewa) tewaByTrack[trk.id] = tewa;
        const rlRec = sim.getRlRecommendation(trk.id);
        if (rlRec) rlRecByTrack[trk.id] = rlRec;
      }

      const nodes = sim.getNodes();
      const extraNodes = sim.getExtraNodes();
      const forecast = sim.getBatteryForecast();
      const particles = sim.getParticles();
      const currentSel = useC2Store.getState().selectedEntity;
      const selTrackId = currentSel?.kind === "track" ? currentSel.id : 0;
      const selCloud =
        particles.find((p) => p.idx === selTrackId) ?? particles[0];
      const bda = sim.getBdaMetrics();

      const activeHostiles = tracks.filter(
        (t) => t.targetStatusObs === 0 && !t.opticalBirdHint && !t.iffConfirmed
      );
      if (bda.totalHostiles > 0 && activeHostiles.length === 0) {
        if (waveCountdownRef.current === null) {
          waveCountdownRef.current = 8.0;
        }
      } else if (waveCountdownRef.current !== null && activeHostiles.length > 0) {
        waveCountdownRef.current = null;
      }

      // Trigger Tier 1 Critical alert if predicted breach < 10s
      const urgent = activeHostiles
        .map((t) => ({ t, tewa: tewaByTrack[t.id] }))
        .find(
          (item) =>
            item.tewa &&
            item.tewa.tCpaSeconds <= 10 &&
            item.tewa.dCpaMeters <= 90
        );
      if (urgent && urgent.tewa && urgentAlertedTrackIdRef.current !== urgent.t.id) {
        urgentAlertedTrackIdRef.current = urgent.t.id;
        pushNotification({
          tier: "critical",
          title: "Imminent Node Breach",
          message: `${formatTrackLabel(urgent.t.id)} → ${nodes[urgent.tewa.primaryThreatenedNode]?.code} in ${urgent.tewa.tCpaSeconds.toFixed(1)}s`,
          sourceKey: `breach-${urgent.t.id}`,
          entityRef: { kind: "track", id: urgent.t.id },
          simTimeSec: sim.getSimTimeSec(),
        });
      } else if (!urgent) {
        urgentAlertedTrackIdRef.current = null;
      }

      syncTelemetrySlice({
        ready: true,
        waveNumber: sim.getWaveNumber(),
        scenarioId: sim.getScenarioId(),
        nodes,
        extraNodes,
        tracks,
        tewaByTrack,
        forecast,
        conformal: sim.getConformal(),
        mctsPlan: sim.getMctsPlan(),
        shadowWhatIf: sim.getShadowWhatIf(),
        topParticleNeff: selCloud ? selCloud.nEff : 2048,
        rlStats: sim.getRlStats(),
        rlRecByTrack,
        logs: [...sim.getEngagementLog()],
        bda,
        activeLaserTargetIdx: sim.getActiveLaserTargetIdx(),
        activeJammerTargetIdx: sim.getActiveJammerTargetIdx(),
        waveSummary: waveCountdownRef.current !== null ? sim.getWaveSummary() : null,
        timelineEvents: sim.getTimelineEvents(),
      });

      const activeTrackId = currentSel?.kind === "track" ? currentSel.id : null;
      setEvidenceRows(
        activeTrackId !== null ? sim.getTrackSensorEvidence(activeTrackId) : []
      );
      setObjectEvents(
        currentSel && currentSel.kind !== "multi"
          ? sim.getObjectTimelineEvents(currentSel)
          : []
      );
    },
    [pushNotification, syncTelemetrySlice]
  );

  const resetAiCaches = useCallback(() => {
    triageCalledRef.current.clear();
    assessCalledRef.current.clear();
    waveCountdownRef.current = null;
    urgentAlertedTrackIdRef.current = null;
    updateAiSlice({
      triageByTrack: {},
      assessByTrack: {},
      doctrineByTrack: {},
      whatIfMeta: null,
    });
  }, [updateAiSlice]);

  // Boot C++20 Wasm Kernel + 20Hz physics + 10Hz countdown + 4Hz UI telemetry
  useEffect(() => {
    let mounted = true;
    let simTimer: number | null = null;
    let countdownTimer: number | null = null;
    let telemetryTimer: number | null = null;

    loadShieldKernel()
      .then((kernel) => {
        if (!mounted) return;
        const sim = new BattlefieldSimulation(kernel, { autoEngage: false });
        simRef.current = sim;
        for (let i = 0; i < 5; i++) sim.step(0.05);
        arenaSnapshotRef.current = buildSnapshotFromSim(sim);
        sync4HzFromSim(sim);

        simTimer = window.setInterval(() => {
          if (!simRef.current) return;
          if (!pausedRef.current) {
            if (pilotedTrackIdRef.current !== null) {
              applyPilotKeyInput();
            }
            if (waveCountdownRef.current !== null) {
              const nextRem = Math.max(0, waveCountdownRef.current - 0.05);
              waveCountdownRef.current = nextRem;
              if (nextRem <= 0) {
                stopPiloting();
                resetAiCaches();
                simRef.current.advanceNextWave();
                for (let i = 0; i < 5; i++) simRef.current.step(0.05);
              }
            } else {
              const scale = timeScaleRef.current;
              if (scale === 2) {
                simRef.current.step(0.05);
                simRef.current.step(0.05);
              } else {
                simRef.current.step(0.05 * scale);
              }
            }
          }
          const pilotTargetIdx = pilotedTrackIdRef.current;
          if (pilotTargetIdx !== null) {
            const target = simRef.current
              .getTruthBda()
              .find((truth) => truth.idx === pilotTargetIdx);
            if (!target || target.status !== 0) {
              stopPiloting(target?.status === 2 ? "destroyed" : "neutralized");
            }
          }
          arenaSnapshotRef.current = buildSnapshotFromSim(simRef.current);
        }, 50);

        countdownTimer = window.setInterval(() => {
          if (!simRef.current) return;
          const tracks = simRef.current.getTracks();
          const trackCountdowns: Record<number, TrackCountdownSnapshot> = {};
          for (const tr of tracks) {
            const tewa = simRef.current.getTewa(tr.id);
            trackCountdowns[tr.id] = {
              tCpaSeconds: tewa?.tCpaSeconds ?? null,
              dCpaMeters: tewa?.dCpaMeters ?? null,
              uncertaintyRadiusM: tr.uncertaintyRadiusM,
              targetStatusObs: tr.targetStatusObs,
            };
          }
          syncCountdownSlice({
            simTimeSec: simRef.current.getSimTimeSec(),
            waveCountdownSec: waveCountdownRef.current,
            trackCountdowns,
          });
          pruneExpiredToasts();
        }, 100);

        telemetryTimer = window.setInterval(() => {
          if (!simRef.current) return;
          sync4HzFromSim(simRef.current);
          const pilotTargetId = pilotedTrackIdRef.current;
          setPilotFlightStatus(
            pilotTargetId === null
              ? null
              : getPilotFlightStatus(simRef.current, pilotTargetId)
          );
        }, 250);
      })
      .catch((err) => {
        setKernelError(
          err instanceof Error ? err.message : "Failed to initialize Wasm kernel"
        );
      });

    return () => {
      mounted = false;
      if (simTimer !== null) window.clearInterval(simTimer);
      if (countdownTimer !== null) window.clearInterval(countdownTimer);
      if (telemetryTimer !== null) window.clearInterval(telemetryTimer);
    };
  }, [
    buildSnapshotFromSim,
    sync4HzFromSim,
    syncCountdownSlice,
    pruneExpiredToasts,
    resetAiCaches,
    applyPilotKeyInput,
    stopPiloting,
    setKernelError,
  ]);

  // Fetch initial environment & ADS-B civil traffic
  const fetchEnvironment = useCallback(() => {
    setPanelError("data", null);
    void fetch("/api/environment")
      .then((r) => (r.ok ? (r.json() as Promise<EnvironmentFeed>) : null))
      .then((feed) => {
        if (!feed) {
          markSourceError("environment-weather", "Environment API unreachable");
          return;
        }
        const rad = (feed.windDirDeg * Math.PI) / 180;
        simRef.current?.setWind(
          Math.cos(rad) * feed.windSpeedMps,
          Math.sin(rad) * feed.windSpeedMps
        );
        simRef.current?.setEnvironment(timeOfDay, feed.fogDensity);
        if (feed.civilAircraft.length > 0) {
          simRef.current?.injectCivilIffTracks(feed.civilAircraft);
        }
        markSourceUpdated(
          "environment-weather",
          feed.weatherSource === "open-meteo" ? "LIVE" : "CACHED"
        );
        markSourceUpdated(
          "adsb-iff",
          feed.adsbSource === "adsb-lol" ? "LIVE" : "CACHED"
        );
        syncTelemetrySlice({
          envFeed: feed,
          civilAircraft: feed.civilAircraft,
        });
      })
      .catch(() => {
        markSourceError("environment-weather", "Network failure");
        setPanelError("data", "Failed to fetch live Open-Meteo / AvioADSB feed.");
      });
  }, [markSourceError, markSourceUpdated, setPanelError, syncTelemetrySlice, timeOfDay]);

  useEffect(() => {
    fetchEnvironment();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runAssessForTrack = useCallback(
    async (
      trk: FusedTrack,
      tewa: TrackTewaAssessment,
      nodesMap: TelemetrySlice["nodes"],
      triageClass?: TriageDecision["classification"],
      force = false
    ) => {
      if (!force && assessCalledRef.current.has(trk.id)) return;
      assessCalledRef.current.add(trk.id);

      const assessReq = {
        seq: trk.id + 1,
        trackId: trk.id,
        rangeM: tewa.rangeFromC2M,
        speedMps: tewa.speedMps,
        uncertaintyRadiusM: trk.uncertaintyRadiusM,
        trackStatus: trk.status,
        snrDb: trk.snrDb,
        rfDetected: trk.rfDetected,
        eoirDetected: trk.eoirDetected,
        opticalBirdHint: trk.opticalBirdHint,
        primaryThreatenedNode: tewa.primaryThreatenedNode,
        predictedBreachSeconds: tewa.tCpaSeconds,
        predictedMissDistanceM: tewa.dCpaMeters,
        recommendedEffector: tewa.recommendedEffector,
        predictedPk: tewa.predictedPk,
        triageClassification: triageClass,
        nodes: NODE_LIST.map((id) => ({
          id,
          hp: nodesMap[id].hp,
          maxHp: nodesMap[id].maxHp,
          status: nodesMap[id].status,
          ammo: nodesMap[id].ammo,
        })),
      };

      if (edgeOnlyRef.current) {
        const edgeBrief = buildDeterministicC2Brief(assessReq);
        updateAiSlice({
          assessByTrack: { ...useC2Store.getState().ai.assessByTrack, [trk.id]: edgeBrief },
        });
        markSourceUpdated("ai-assess", "CACHED");
        return;
      }

      updateAiSlice({ assessLoading: true });
      setPanelError("inspector", null);
      try {
        const res = await fetch("/api/assess", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(assessReq),
        });
        if (res.ok) {
          const json = (await res.json()) as AssessApiResponse;
          updateAiSlice({
            assessByTrack: { ...useC2Store.getState().ai.assessByTrack, [trk.id]: json },
            assessLoading: false,
          });
          markSourceUpdated("ai-assess", "LIVE");
        } else {
          updateAiSlice({
            assessByTrack: {
              ...useC2Store.getState().ai.assessByTrack,
              [trk.id]: buildDeterministicC2Brief(assessReq, "HTTP fallback active"),
            },
            assessLoading: false,
          });
          markSourceError("ai-assess", `HTTP ${res.status}`);
        }
      } catch {
        updateAiSlice({
          assessByTrack: {
            ...useC2Store.getState().ai.assessByTrack,
            [trk.id]: buildDeterministicC2Brief(assessReq, "Offline edge fallback"),
          },
          assessLoading: false,
        });
        markSourceError("ai-assess", "AI assessment unreachable");
      }
    },
    [markSourceError, markSourceUpdated, setPanelError, updateAiSlice]
  );

  // Event-triggered AI triage & doctrine (strictly once per confirmed track)
  const selectedTrackId =
    selectedEntity?.kind === "track" ? selectedEntity.id : null;

  useEffect(() => {
    for (const trk of telemetry.tracks) {
      if (trk.targetStatusObs === 2 || trk.confirmedHits < 3) continue;
      if (triageCalledRef.current.has(trk.id)) continue;
      const tewa = telemetry.tewaByTrack[trk.id];
      if (!tewa) continue;

      triageCalledRef.current.add(trk.id);
      audioEngine.playTrackConfirmed();

      const triageReq = {
        seq: trk.id + 1,
        trackId: trk.id,
        rangeM: tewa.rangeFromC2M,
        speedMps: tewa.speedMps,
        cpaSeconds: tewa.tCpaSeconds,
        cpaDistanceM: tewa.dCpaMeters,
        targetNodeId: tewa.primaryThreatenedNode,
        rfDetected: trk.rfDetected,
        snrDb: trk.snrDb,
        trackStatus: trk.status,
        uncertaintyRadiusM: trk.uncertaintyRadiusM,
        opticalBirdHint: trk.opticalBirdHint,
      };

      const doctrinePayload = {
        trackId: trk.id,
        rangeM: tewa.rangeFromC2M,
        speedMps: tewa.speedMps,
        altitudeM: trk.pos.y,
        rcsM2: trk.iffConfirmed ? 8.5 : 0.08,
        rfWatts: trk.rfDetected ? 2.5 : 0,
        snrDb: trk.snrDb,
        maneuverProbability: trk.maneuverProbability ?? 0.2,
        acousticHz: trk.acousticDetected ? (trk.acousticHz ?? 140) : 0,
        iffTransponder: Boolean(trk.iffConfirmed),
      };

      if (edgeOnlyRef.current) {
        const edgeDecision = buildDeterministicTriageBrief(triageReq);
        const edgeDoc = classifyEdgeDoctrine(doctrinePayload);
        updateAiSlice({
          triageByTrack: {
            ...useC2Store.getState().ai.triageByTrack,
            [trk.id]: edgeDecision,
          },
          doctrineByTrack: {
            ...useC2Store.getState().ai.doctrineByTrack,
            [trk.id]: {
              trackId: trk.id,
              doctrine: edgeDoc.doctrine,
              confidence: edgeDoc.confidence,
              probabilities: {
                SEAD_HUNTER: edgeDoc.doctrine === "SEAD_HUNTER" ? edgeDoc.confidence : 0.05,
                DARK_SWARM: edgeDoc.doctrine === "DARK_SWARM" ? edgeDoc.confidence : 0.05,
                DECOY_FEINT: edgeDoc.doctrine === "DECOY_FEINT" ? edgeDoc.confidence : 0.05,
                CIVIL_IFF: edgeDoc.doctrine === "CIVIL_IFF" ? edgeDoc.confidence : 0.05,
              },
              runtime: "ts-onnx-weights-fallback",
              latencyMs: 1,
            },
          },
        });
        markSourceUpdated("ai-triage", "CACHED");
        if (edgeDecision.escalateToAssess && trk.id === selectedTrackId) {
          void runAssessForTrack(trk, tewa, telemetry.nodes, edgeDecision.classification);
        }
        continue;
      }

      void (async () => {
        try {
          const triageRes = await fetch("/api/triage", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(triageReq),
          });
          if (!triageRes.ok) return;
          const decision = (await triageRes.json()) as TriageDecision;
          updateAiSlice({
            triageByTrack: {
              ...useC2Store.getState().ai.triageByTrack,
              [trk.id]: decision,
            },
          });
          markSourceUpdated("ai-triage", "LIVE");

          void fetch("/api/predict-intent", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(doctrinePayload),
          })
            .then((r) => (r.ok ? (r.json() as Promise<ClassifyResponse>) : null))
            .then((clf) => {
              if (clf) {
                updateAiSlice({
                  doctrineByTrack: {
                    ...useC2Store.getState().ai.doctrineByTrack,
                    [trk.id]: clf,
                  },
                });
                markSourceUpdated("onnx-doctrine", "LIVE");
              }
            })
            .catch(() => {});

          if (decision.escalateToAssess && trk.id === selectedTrackId) {
            await runAssessForTrack(
              trk,
              tewa,
              telemetry.nodes,
              decision.classification
            );
          }
        } catch {
          markSourceError("ai-triage", "Triage API error");
        }
      })();
    }
  }, [
    telemetry.tracks,
    telemetry.tewaByTrack,
    telemetry.nodes,
    selectedTrackId,
    runAssessForTrack,
    updateAiSlice,
    markSourceUpdated,
    markSourceError,
  ]);

  // Focus camera explicitly (Assets / Omnibar / ContextMenu Focus)
  const handleFocusEntity = useCallback((entity: SingleSelectedEntity) => {
    if (!simRef.current) return;
    if (entity.kind === "track") {
      const trk = simRef.current.getTracks().find((t) => t.id === entity.id);
      if (trk) setFlyToTarget({ pos: trk.pos, nonce: Date.now() });
    } else if (entity.kind === "node") {
      const n = simRef.current.getNodes()[entity.id];
      if (n) setFlyToTarget({ pos: n.pos, nonce: Date.now() });
    }
  }, []);

  // Arm-then-confirm workflow
  const handleArmOrConfirm = useCallback(
    (effector: ArmableEffectorKey) => {
      if (!simRef.current) return;
      const currArmed = useC2Store.getState().armedEffector;
      if (
        currArmed &&
        currArmed.effector === effector &&
        currArmed.trackId === selectedTrackId
      ) {
        const res = confirmArmedEffector((trackId, act) => {
          const simRes = simRef.current!.engageTrack(trackId, act, true);
          if (simRes.authorized) {
            if (act === "HARD_KILL_VLS_MISSILE") audioEngine.playVlsLaunch();
            else if (act === "HARD_KILL_35MM_CIWS") audioEngine.playCiwsBurst();
            pushNotification({
              tier: "info",
              title: "Effector Committed",
              message: `${formatTrackLabel(trackId)}: ${act}`,
              sourceKey: `commit-${trackId}-${act}`,
              entityRef: { kind: "track", id: trackId },
            });
          }
          return simRes;
        });
        const latestAudit = useC2Store.getState().auditTrail.at(-1);
        if (latestAudit) simRef.current.recordAuditEntry(latestAudit);
        if (res.authorized) sync4HzFromSim(simRef.current);
      } else {
        armEffector(effector, selectedTrackId ?? undefined);
        const latestAudit = useC2Store.getState().auditTrail.at(-1);
        if (latestAudit) simRef.current.recordAuditEntry(latestAudit);
      }
    },
    [
      selectedTrackId,
      armEffector,
      confirmArmedEffector,
      pushNotification,
      sync4HzFromSim,
    ]
  );

  const handleSubmitWhatIf = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      const trimmed = ai.whatIfQuery.trim();
      if (!trimmed || !simRef.current || ai.whatIfLoading) return;
      const sim = simRef.current;

      if (edgeOnlyRef.current) {
        const lower = trimmed.toLowerCase();
        const nodeNames: Array<[NodeId, RegExp]> = [
          ["RADAR_XTAR3D", /\b(\d{1,2})\s*(?:x\s*)?radars?\b/],
          ["EOIR_HEL_MSU", /\b(\d{1,2})\s*(?:x\s*)?(?:hel|msu|eo\/?ir)\b/],
          ["ESM_RF_JAMMER", /\b(\d{1,2})\s*(?:x\s*)?(?:esm|jammers?)\b/],
          ["VLS_SKYKNIGHT", /\b(\d{1,2})\s*(?:x\s*)?vls\b/],
          ["CIWS_35MM_GUN", /\b(\d{1,2})\s*(?:x\s*)?(?:ciws|35\s*mm)\b/],
          ["C2_SKYMASTER", /\b(\d{1,2})\s*(?:x\s*)?(?:c2|skymaster)\b/],
        ];
        const nodeCounts = nodeNames.flatMap(([kind, pattern]) => {
          const match = lower.match(pattern);
          return match ? [{ kind, count: Number(match[1]) }] : [];
        });
        const droneCount = lower.match(/\b(\d{1,2})\s*(?:x\s*)?(?:drones?|uavs?)\b/);
        const fog = lower.match(/fog[^0-9]*(\d{1,3})\s*%?/);
        const wind = lower.match(/wind[^0-9]*(\d{1,2})\s*(?:m\/s|mps)?/);
        const rawPlan = {
          nodeCounts,
          aircraftCounts: droneCount ? [{ kind: "DRONE", count: Number(droneCount[1]) }] : [],
          fogDensity: fog ? Math.min(1, Number(fog[1]) / 100) : null,
          windSpeedMps: wind ? Math.min(40, Number(wind[1])) : null,
          rationale: `RULE-BASED scenario edit: ${trimmed}`,
          clarification: nodeCounts.length || droneCount || fog || wind ? undefined : "Specify a count such as 2 radars and 30 drones.",
          aiSource: "deterministic-fallback",
          modelUsed: "edge-count-parser",
          generatedAtIso: new Date().toISOString(),
        };
        const parsed = ScenarioEditPlanSchema.safeParse(rawPlan);
        if (!parsed.success) throw new Error("Scenario request is invalid or exceeds capacity.");
        if (parsed.data.clarification) {
          pushNotification({ tier: "warning", title: "Clarification Needed", message: parsed.data.clarification, sourceKey: "whatif-clarify" });
          return;
        }
        try {
          useC2Store.getState().returnToLive();
          sim.applyScenarioEdit(parsed.data, trimmed);
          updateAiSlice({ whatIfMeta: parsed.data });
          sync4HzFromSim(sim);
          pushNotification({ tier: "info", title: "What-If Applied", message: parsed.data.rationale, sourceKey: "whatif-complete" });
        } catch (error) {
          pushNotification({
            tier: "warning",
            title: "What-If Not Applied",
            message: error instanceof Error ? error.message : "Scenario capacity exceeded.",
            sourceKey: "whatif-error",
          });
        }
        return;
      }

      updateAiSlice({ whatIfLoading: true });
      try {
        const res = await fetch("/api/whatif", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: trimmed,
            currentFogDensity: telemetry.envFeed?.fogDensity ?? 0.1,
            currentWindMps: telemetry.envFeed?.windSpeedMps ?? 4.0,
            currentScene: sim.getScenarioControlState(),
          }),
        });
        if (res.ok) {
          const parsed = ScenarioEditPlanSchema.safeParse(await res.json());
          if (!parsed.success) throw new Error("Scenario edit response failed validation.");
          useC2Store.getState().returnToLive();
          sim.applyScenarioEdit(parsed.data, trimmed);
          updateAiSlice({ whatIfMeta: parsed.data, whatIfLoading: false });
          sync4HzFromSim(sim);
          pushNotification({
            tier: "info",
            title: "What-If Applied",
            message: parsed.data.rationale,
            sourceKey: "whatif-complete",
          });
        } else {
          pushNotification({ tier: "warning", title: "What-If Not Applied", message: "The request could not be parsed. Try a count such as 2 radars and 30 drones.", sourceKey: "whatif-error" });
          updateAiSlice({ whatIfLoading: false });
        }
      } catch (error) {
        pushNotification({
          tier: "warning",
          title: "What-If Not Applied",
          message: error instanceof Error ? error.message : "The scenario edit failed validation.",
          sourceKey: "whatif-error",
        });
        updateAiSlice({ whatIfLoading: false });
      }
    },
    [
      ai.whatIfQuery,
      ai.whatIfLoading,
      telemetry.envFeed,
      updateAiSlice,
      sync4HzFromSim,
      pushNotification,
    ]
  );

  // Global v5.1 Keyboard Controller
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isSlider =
        tag === "INPUT" && (target as HTMLInputElement).type === "range";
      const isTextEntry =
        Boolean(target?.isContentEditable) ||
        target?.getAttribute("role") === "textbox" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        (tag === "INPUT" && !isSlider);

      if (pilotedTrackIdRef.current !== null) {
        if (e.key === "Escape") {
          e.preventDefault();
          stopPiloting();
          return;
        }
        if (isTextEntry || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
        if (PILOT_KEY_INPUT[e.code]) {
          e.preventDefault();
          pressedPilotKeysRef.current.add(e.code);
          applyPilotKeyInput();
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOmnibarOpen(!useC2Store.getState().omnibarOpen);
        return;
      }

      if (isTextEntry) {
        if (e.key === "Escape") handleEscape();
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        handleEscape();
        return;
      }

      if (e.key === "?") {
        e.preventDefault();
        setHotkeysOpen(!useC2Store.getState().hotkeysOpen);
        return;
      }

      if (e.key === " " && !isSlider) {
        e.preventDefault();
        setPaused(!useC2Store.getState().paused);
        return;
      }

      if (e.key === "Enter" && useC2Store.getState().armedEffector !== null) {
        e.preventDefault();
        const eff = useC2Store.getState().armedEffector!.effector;
        handleArmOrConfirm(eff);
        return;
      }

      if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        (e.key === "1" || e.key === "2" || e.key === "3" || e.key === "4" || e.key === "5")
      ) {
        e.preventDefault();
        const eff = EFFECTOR_HOTKEY_MAP[e.key];
        armEffector(eff, selectedTrackId ?? undefined);
        const latestAudit = useC2Store.getState().auditTrail.at(-1);
        if (latestAudit) simRef.current?.recordAuditEntry(latestAudit);
        return;
      }

      const lower = e.key.toLowerCase();
      if (lower === "l") toggleDrawer("layers");
      else if (lower === "a") toggleDrawer("assets");
      else if (lower === "d") toggleDrawer("data");
      else if (lower === "y") toggleDrawer("analytics");
      else if (lower === "r") toggleDrawer("redteam");
      else if (lower === "v") {
        setPipMinimized(false);
        setPipMode(pip.mode === "DRONE_FPV" ? "OFF" : "DRONE_FPV");
      } else if (lower === "n") {
        setPipMinimized(false);
        setPipMode(
          pip.mode === "ACTIVE_NODE_BORESIGHT" ? "OFF" : "ACTIVE_NODE_BORESIGHT"
        );
      } else if (lower === "m") toggleAudioMuted();
      else if (lower === "t") {
        if (e.shiftKey) toggleLayer("groundTruthBda");
        else returnToLive();
      } else if (e.key === "Home") {
        setCameraPov("OVERVIEW");
        setCameraResetNonce((n) => n + 1);
      } else if (e.key === "[" || e.key === "]") {
        const active = telemetry.tracks.filter((tr) => tr.targetStatusObs !== 2);
        if (active.length === 0) return;
        const idx = active.findIndex((tr) => tr.id === selectedTrackId);
        const nextIdx =
          e.key === "]"
            ? (idx + 1) % active.length
            : (idx - 1 + active.length) % active.length;
        selectEntity({ kind: "track", id: active[nextIdx].id }, "manual");
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (
        pilotedTrackIdRef.current !== null &&
        PILOT_KEY_INPUT[e.code] &&
        pressedPilotKeysRef.current.delete(e.code)
      ) {
        e.preventDefault();
        applyPilotKeyInput();
      }
    };

    const onWindowBlur = () => clearPilotKeyInput();
    const onVisibilityChange = () => {
      if (document.hidden) clearPilotKeyInput();
    };
    const onFocusIn = (e: FocusEvent) => {
      const focused = e.target as HTMLElement | null;
      const tag = focused?.tagName;
      if (
        focused?.isContentEditable ||
        focused?.getAttribute("role") === "textbox" ||
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT"
      ) {
        clearPilotKeyInput();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [
    applyPilotKeyInput,
    clearPilotKeyInput,
    selectedTrackId,
    pip.mode,
    telemetry.tracks,
    setOmnibarOpen,
    handleEscape,
    setHotkeysOpen,
    setPaused,
    handleArmOrConfirm,
    armEffector,
    toggleDrawer,
    setPipMinimized,
    setPipMode,
    toggleAudioMuted,
    toggleLayer,
    returnToLive,
    setCameraPov,
    selectEntity,
    stopPiloting,
  ]);

  const downloadTextFile = useCallback(
    (filename: string, content: string, mime: string) => {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      pushNotification({
        tier: "info",
        title: "Export Complete",
        message: `Downloaded ${filename}`,
        sourceKey: `export-${filename}`,
      });
    },
    [pushNotification]
  );

  const handleLoadSampleRaid = useCallback(
    (rows: DroneRfPolarRow[], label: string) => {
      if (!simRef.current) return;
      stopPiloting();
      resetAiCaches();
      simRef.current.ingestDroneRfPolarRows(rows, label);
      selectEntity({ kind: "track", id: 0 }, "manual");
      sync4HzFromSim(simRef.current);
      setUploadStatus(`Loaded ${rows.length} polar frames (${label})`);
    },
    [resetAiCaches, selectEntity, stopPiloting, sync4HzFromSim]
  );

  const handleUploadFile = useCallback(
    async (file: File) => {
      if (!simRef.current) return;
      try {
        const text = await file.text();
        const polarRows = parseDroneRfCsvText(text);
        if (polarRows && polarRows.length > 0) {
          handleLoadSampleRaid(polarRows, file.name);
          return;
        }
        const rows: SensorCsvRow[] = [];
        if (file.name.endsWith(".json")) {
          const arr = JSON.parse(text) as unknown;
          if (Array.isArray(arr)) {
            for (const item of arr) {
              const p = SensorCsvRowSchema.safeParse(item);
              if (p.success) rows.push(p.data);
            }
          }
        } else {
          const lines = text
            .split(/\r?\n/)
            .filter((l) => l.trim().length > 0 && !l.startsWith("#"));
          for (const line of lines) {
            if (/^x[,;\t]/i.test(line)) continue;
            const cols = line.split(/[,\t;]/).map((c) => Number(c.trim()));
            if (cols.length >= 6 && cols.slice(0, 6).every((n) => Number.isFinite(n))) {
              const parsed = SensorCsvRowSchema.safeParse({
                x: cols[0],
                y: cols[1],
                z: cols[2],
                vx: cols[3],
                vy: cols[4],
                vz: cols[5],
                rcsM2: Number.isFinite(cols[6]) ? cols[6] : 0.08,
                rfWatts: Number.isFinite(cols[7]) ? cols[7] : 0.0,
                warheadKg: Number.isFinite(cols[8]) ? cols[8] : 6.0,
                iffConfirmed: cols[9] === 1,
              });
              if (parsed.success) rows.push(parsed.data);
            }
          }
        }
        if (rows.length > 0) {
          resetAiCaches();
          stopPiloting();
          simRef.current.ingestSensorUpload(rows, file.name);
          selectEntity({ kind: "track", id: 0 }, "manual");
          sync4HzFromSim(simRef.current);
          setUploadStatus(`Loaded ${rows.length} tracks (${file.name})`);
        } else {
          setUploadStatus("No valid telemetry rows found in upload.");
        }
      } catch {
        setUploadStatus("Invalid CSV/JSON upload format.");
      }
    },
    [handleLoadSampleRaid, resetAiCaches, selectEntity, stopPiloting, sync4HzFromSim]
  );

  const selectedTrack =
    selectedTrackId !== null
      ? telemetry.tracks.find((tr) => tr.id === selectedTrackId) ?? null
      : null;
  const selectedHostileTrackId =
    selectedTrack &&
    selectedTrack.targetStatusObs === 0 &&
    getAffiliationForTrack(selectedTrack) === "HOSTILE"
      ? selectedTrack.id
      : null;

  useEffect(() => {
    const syncSelectedSimData = () => {
      const sim = simRef.current;
      const sel = useC2Store.getState().selectedEntity;
      if (!sim) {
        setEvidenceRows([]);
        setObjectEvents([]);
        return;
      }
      const trkId = sel?.kind === "track" ? sel.id : null;
      setEvidenceRows(trkId !== null ? sim.getTrackSensorEvidence(trkId) : []);
      setObjectEvents(
        sel && sel.kind !== "multi" ? sim.getObjectTimelineEvents(sel) : []
      );
    };
    const timer = window.setTimeout(syncSelectedSimData, 0);
    const unsub = useC2Store.subscribe((state, prev) => {
      if (state.selectedEntity !== prev.selectedEntity) {
        syncSelectedSimData();
      }
    });
    return () => {
      window.clearTimeout(timer);
      unsub();
    };
  }, []);

  return (
    <div
      className="relative h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]"
      data-testid="bharat-shield-v51-root"
      data-drawer-open={activeDrawer ? "true" : "false"}
    >
      {/* Full-Bleed 3D Tactical Valley Canvas (z=0) */}
      <main
        aria-label="3D Tactical Valley"
        className="fixed inset-0 z-0 h-screen w-screen overflow-hidden"
      >
        <TacticalArena
          snapshotRef={arenaSnapshotRef}
          selectedTrack={selectedTrack}
          selectedEntity={selectedEntity}
          selectedTrackId={selectedTrackId}
          selectedNodeId={
            selectedEntity?.kind === "node" ? selectedEntity.id : "RADAR_XTAR3D"
          }
          layers={layers}
          pilotedTrackId={pilotedTrackId}
          pilotFlightStatus={pilotFlightStatus}
          layerOpacity={layerOpacity}
          futureHorizonSec={Math.max(0, timelineOffsetSec)}
          cameraPov={cameraPov}
          pipLayout={pip}
          opticalMode={opticalMode}
          timeOfDay={timeOfDay}
          forecast={telemetry.forecast}
          nodes={telemetry.nodes}
          activeMctsPreviewBranch={activeMctsPreviewBranch}
          reducedMotion={reducedMotion}
          cameraResetNonce={cameraResetNonce}
          flyToTarget={flyToTarget}
          perfTier={perf.tier}
          onSelectEntity={(ent) => selectEntity(ent, "manual")}
          onToggleMultiSelect={(item) => toggleMultiSelectItem(item)}
          onMarqueeSelect={(items) =>
            selectEntity({ kind: "multi", items }, "manual")
          }
          onHoverEntity={(hover) => setHoverEntity(hover)}
          onContextMenuRequest={(req) => openContextMenu(req)}
          onWebGlContextLost={(lost) => setWebglContextLost(lost)}
          onPerfTierChange={(tier, fps) => setPerfState(tier, fps)}
          onStopPiloting={() => stopPiloting()}
        />
      </main>

      {/* Accessible Map Alternative (Skip to track list) */}
      <TacticalSummaryTable />

      {/* 4px Peripheral Mode Strip & 36px Top Status Bar */}
      <ModeStrip />
      <TopNavbar />

      {/* 48px Left Tool Rail + Single 320px Tool Drawer */}
      <ToolRail
        renderDrawerContent={(drawerId) => {
          if (drawerId === "layers") {
            return (
              <LayersDrawer
                layerOpacity={layerOpacity}
                cameraLocked={pilotedTrackId !== null}
                onChangeLayerOpacity={(k, v) =>
                  setLayerOpacity((prev) => ({ ...prev, [k]: v }))
                }
              />
            );
          }
          if (drawerId === "assets") {
            return (
              <AssetsDrawer
                onFocusNode={(nid) =>
                  handleFocusEntity({ kind: "node", id: nid })
                }
              />
            );
          }
          if (drawerId === "data") {
            return (
              <DataDrawer
                uploadStatus={uploadStatus}
                onUploadFile={(f) => void handleUploadFile(f)}
                onLoadSampleRaid={handleLoadSampleRaid}
                onBuildCotXml={() =>
                  simRef.current
                    ? generateCotXml(
                        simRef.current.getTracks(),
                        simRef.current.getNodes(),
                        simRef.current.getMctsPlan(),
                        auditTrail
                      )
                    : "<bharatShieldCotFeed/>"
                }
                onBuildGeoJson={() =>
                  simRef.current
                    ? JSON.stringify(
                        generateGeoJson(
                          simRef.current.getTracks(),
                          simRef.current.getNodes(),
                          simRef.current.getMctsPlan()
                        ),
                        null,
                        2
                      )
                    : "{}"
                }
                onBuildReportJson={() =>
                  simRef.current
                    ? JSON.stringify(
                        {
                          ...simRef.current.exportIntelligenceReport(),
                          auditTrail,
                        },
                        null,
                        2
                      )
                    : "{}"
                }
                onDownloadText={downloadTextFile}
                onRetryEnvironment={fetchEnvironment}
              />
            );
          }
          if (drawerId === "analytics") {
            return (
              <AnalyticsDrawer
                activeMctsPreviewBranch={activeMctsPreviewBranch}
                onSelectMctsBranch={setActiveMctsPreviewBranch}
              />
            );
          }
          return (
            <RedTeamDrawer
              degradedSensors={degradedSensors}
              selectedHostileTrackId={selectedHostileTrackId}
              pilotedTrackId={pilotedTrackId}
              onStartPiloting={startPiloting}
              onStopPiloting={() => stopPiloting()}
              onSelectScenario={(id: ScenarioId) => {
                if (!simRef.current) return;
                stopPiloting();
                resetAiCaches();
                simRef.current.loadScenario(id, 1);
                for (let i = 0; i < 5; i++) simRef.current.step(0.05);
                selectEntity({ kind: "track", id: 0 }, "auto");
                sync4HzFromSim(simRef.current);
              }}
              onSabotageNode={(nodeId) => {
                if (!simRef.current) return;
                simRef.current.sabotageNode(nodeId);
                recordAuditEntry({
                  simTimeSec: simRef.current.getSimTimeSec(),
                  action: "RED_TEAM_MUTATION",
                  nodeId,
                  authorized: true,
                  reason: `Sabotaged ${nodeId} offline`,
                });
                sync4HzFromSim(simRef.current);
              }}
              onToggleDegradeSensor={(nodeId) => {
                if (!simRef.current) return;
                const nextDeg = !degradedSensors.includes(nodeId);
                simRef.current.setSensorDegraded(nodeId, nextDeg);
                setDegradedSensors(simRef.current.getDegradedSensors());
                if (nextDeg) {
                  pushNotification({
                    tier: "warning",
                    title: "Sensor Degraded",
                    message: `${telemetry.nodes[nodeId]?.code ?? nodeId} down-weighted in EKF fusion.`,
                    sourceKey: `degraded-${nodeId}`,
                    entityRef: { kind: "node", id: nodeId },
                  });
                }
                sync4HzFromSim(simRef.current);
              }}
              onSpawnDarkFlanker={() => {
                if (!simRef.current) return;
                const slot = simRef.current.spawnFlankerAt({
                  x: 1150,
                  y: 260,
                  z: 1150,
                });
                for (let i = 0; i < 5; i++) simRef.current.step(0.05);
                sync4HzFromSim(simRef.current);
                selectEntity({ kind: "track", id: slot }, "manual");
              }}
            />
          );
        }}
      />

      {/* Top-Right 360px Entity Inspector */}
      <EntityInspector
        evidenceRows={evidenceRows}
        objectEvents={objectEvents}
        reducedMotion={reducedMotion}
        onArmOrConfirm={handleArmOrConfirm}
        onFocusEntity={handleFocusEntity}
        onJumpTimelineToSimSec={(targetSimSec) => {
          const liveTime = simRef.current?.getSimTimeSec() ?? 0;
          setTimelineOffsetSec(targetSimSec - liveTime);
        }}
        onRetryAiAssess={() => {
          if (selectedTrack && telemetry.tewaByTrack[selectedTrack.id]) {
            void runAssessForTrack(
              selectedTrack,
              telemetry.tewaByTrack[selectedTrack.id],
              telemetry.nodes,
              undefined,
              true
            );
          }
        }}
        onExportSelectedJson={() => {
          if (!simRef.current) return;
          downloadTextFile(
            JSON.stringify(
              {
                selectedEntity,
                auditTrail,
                tracks: telemetry.tracks,
              },
              null,
              2
            ),
            "bharat-shield-selection.json",
            "application/json"
          );
        }}
      />

      {/* Bottom-Left Map Legend Chip */}
      <MapLegend />

      {/* Centered Bottom Dock (-60s..+15s Timeline + What-If) */}
      <FutureScrubber
        onSubmitWhatIf={handleSubmitWhatIf}
        onClearShadowWhatIf={() => {
          const sim = simRef.current;
          if (sim?.undoLastScenarioEdit()) {
            sync4HzFromSim(sim);
            arenaSnapshotRef.current = buildSnapshotFromSim(sim);
          } else {
            sim?.clearShadowWhatIf();
          }
          updateAiSlice({ whatIfMeta: null });
        }}
      />

      {/* Scissored PiP Targeting Pod Chrome */}
      <PipPodOverlay
        onManualMinimizedChange={() => {
          autoMinimizedPipRef.current = false;
        }}
      />

      {/* Overlays: Omnibar (Cmd/Ctrl+K), Context Menu, 3-Tier Notifications, Hotkeys (?), Hover Tooltip, WebGL Recovery */}
      <OmnibarModal
        onFocusEntity={handleFocusEntity}
        onOpenDataExport={() => toggleDrawer("data")}
        onResetOverview={() => {
          setCameraPov("OVERVIEW");
          setCameraResetNonce((n) => n + 1);
        }}
      />

      <ContextMenuOverlay
        onFocusEntity={handleFocusEntity}
        onSpawnFlankerAt={(pos) => {
          if (!simRef.current) return;
          const slot = simRef.current.spawnFlankerAt(pos);
          for (let i = 0; i < 4; i++) simRef.current.step(0.05);
          sync4HzFromSim(simRef.current);
          selectEntity({ kind: "track", id: slot }, "manual");
        }}
      />

      <NotificationLayer onDownloadJson={downloadTextFile} />
      <HotkeysDialog />
      <HoverTooltipOverlay />
      <WebGlRecoveryBanner />

      {/* Out-of-scope narrow viewport (< 1024px) read-only notice */}
      {narrowViewport && (
        <div className="fixed inset-x-3 bottom-20 z-[80]">
          <Callout intent="warning" title="Read-Only Narrow Viewport">
            Operational C2 engagement requires viewport ≥ 1024 px.
          </Callout>
        </div>
      )}

      {/* Polite live region for armed effector announcements */}
      <div className="sr-only" aria-live="polite" role="status">
        {armedEffector
          ? `Armed ${armedEffector.effector} on ${formatTrackLabel(armedEffector.trackId)}. Press Enter or click again to confirm.`
          : ""}
      </div>

      {/* Wave Clear Intermission Notice */}
      {telemetry.waveSummary && (
        <div className="pointer-events-auto fixed left-1/2 top-24 z-[45] -translate-x-1/2">
          <Callout
            intent="success"
            className="gotham-glass !border-[var(--accent-civil-stroke)]"
          >
            <div className="flex items-center gap-3 text-[12px]">
              <span>
                Wave {telemetry.waveSummary.waveNumber} cleared (
                {telemetry.waveSummary.threatsNeutralized}/
                {telemetry.waveSummary.totalHostiles} neutralized)
              </span>
              <Button
                small
                intent="primary"
                text="Next Wave"
                onClick={() => {
                  if (!simRef.current) return;
                  stopPiloting();
                  resetAiCaches();
                  simRef.current.advanceNextWave();
                  for (let i = 0; i < 5; i++) simRef.current.step(0.05);
                  sync4HzFromSim(simRef.current);
                }}
              />
            </div>
          </Callout>
        </div>
      )}
    </div>
  );
}
