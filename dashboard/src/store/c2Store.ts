import { create } from "zustand";
import {
  checkCiwsBackstopTs,
  checkRoeAuthorization,
  computeLeadInterceptPoint,
  createDefaultBatteryNodes,
  distance3D,
} from "@/engine/tewaPolicy";
import type { Locale } from "@/i18n/strings";
import { SENSOR_CATALOG } from "@/types/v51";
import { formatTrackLabel } from "@/utils/formatters";
import { uxTelemetry } from "@/utils/telemetry";
import type {
  AiIntelligenceSlice,
  ArmableEffectorKey,
  ArmedEffectorState,
  BatteryCounterfactualForecast,
  BatteryNodeState,
  CameraPovId,
  ContextMenuState,
  CountdownSlice,
  DataSourceHealth,
  DataSourceId,
  EffectorAction,
  FusedTrack,
  HoverEntityState,
  InspectorTabId,
  LayerVisibilityState,
  MultiSelectItem,
  NodeId,
  NotificationItem,
  NotificationTier,
  OperatorAuditAction,
  OperatorAuditEntry,
  OpticalShaderMode,
  PerfState,
  PerfTier,
  PipCorner,
  PipLayoutState,
  PipMode,
  RedTeamConfirmationAction,
  SelectedEntity,
  SelectionSource,
  SensorModality,
  SingleSelectedEntity,
  SystemHealthState,
  TelemetrySlice,
  TimeOfDay,
  TimelineMode,
  TopThreatCandidate,
  ToolDrawerId,
  TrackTewaAssessment,
} from "@/types/v51";

export const ARM_DURATION_MS = 4000;
export const CRITICAL_COALESCE_WINDOW_MS = 3000;
export const WARNING_TOAST_DURATION_MS = 6000;
export const INFO_TOAST_DURATION_MS = 4000;

export const EFFECTOR_TO_NODE_ID: Readonly<Record<ArmableEffectorKey, NodeId>> = {
  OPTICAL_DAZZLE: "EOIR_HEL_MSU",
  DIRECTED_ENERGY_HEL: "EOIR_HEL_MSU",
  SOFT_KILL_EW_JAM: "ESM_RF_JAMMER",
  HARD_KILL_VLS_MISSILE: "VLS_SKYKNIGHT",
  HARD_KILL_35MM_CIWS: "CIWS_35MM_GUN",
};

export interface EvaluateEffectorRoeResult {
  authorized: boolean;
  reason: string;
  nodeId: NodeId;
}

export function evaluateEffectorRoe(params: {
  track: FusedTrack;
  effector: ArmableEffectorKey;
  nodes: Record<NodeId, BatteryNodeState>;
  forecast?: BatteryCounterfactualForecast | null;
  collateralHouseId?: number;
  selectedTrackId?: number;
  operatorApproved?: boolean;
}): EvaluateEffectorRoeResult {
  const {
    track,
    effector,
    nodes,
    forecast,
    collateralHouseId: explicitCollateralHouseId,
    selectedTrackId,
    operatorApproved = true,
  } = params;

  const nodeId = EFFECTOR_TO_NODE_ID[effector];
  const effectorNode = nodes[nodeId];

  if (
    !Number.isFinite(track.pos.x) ||
    !Number.isFinite(track.pos.y) ||
    !Number.isFinite(track.pos.z)
  ) {
    return {
      authorized: false,
      reason: "INVALID_TRACK_POS: Non-finite track coordinates.",
      nodeId,
    };
  }

  if (track.targetStatusObs === 2) {
    return {
      authorized: false,
      reason: "TARGET_NEUTRALIZED: Track already destroyed",
      nodeId,
    };
  }

  let collateralHouseId = -1;
  if (effector === "HARD_KILL_35MM_CIWS") {
    if (explicitCollateralHouseId !== undefined) {
      collateralHouseId = explicitCollateralHouseId;
    } else {
      const perTrackBackstop = checkCiwsBackstopTs(
        computeLeadInterceptPoint(track.pos, track.vel, effectorNode.pos, 1050),
        effectorNode.pos
      );
      if (perTrackBackstop >= 0) {
        collateralHouseId = perTrackBackstop;
      } else if (
        selectedTrackId !== undefined &&
        selectedTrackId === track.id &&
        forecast &&
        forecast.collateralHouseId >= 0
      ) {
        collateralHouseId = forecast.collateralHouseId;
      }
    }
  }

  const roe = checkRoeAuthorization({
    operatorApproved,
    confirmedHits: track.confirmedHits,
    isBiologicalBird: track.opticalBirdHint,
    isFriendlyIff: Boolean(track.iffConfirmed),
    effectorNodeHp: effectorNode?.hp ?? 0,
    ammoRemaining: effectorNode?.ammo ?? 0,
    collateralHouseId,
  });

  if (!roe.authorized) {
    return { ...roe, nodeId };
  }

  const distToEffector = distance3D(track.pos, effectorNode.pos);
  if (!Number.isFinite(distToEffector)) {
    return {
      authorized: false,
      reason: "INVALID_TRACK_POS: Non-finite effector range.",
      nodeId,
    };
  }

  if (effector === "OPTICAL_DAZZLE" && distToEffector > 1800) {
    return {
      authorized: false,
      reason: `OUT_OF_ENVELOPE: Range ${Math.round(distToEffector)} m exceeds 1,800 m Optical Dazzle beam limit.`,
      nodeId,
    };
  }

  if (effector === "SOFT_KILL_EW_JAM") {
    if (!track.rfDetected) {
      return {
        authorized: false,
        reason:
          "EW_INEFFECTIVE: Target is RF-silent (dark/autonomous); route to HEL/CIWS.",
        nodeId,
      };
    }
    if (distToEffector > 6000) {
      return {
        authorized: false,
        reason: "OUT_OF_ENVELOPE: Target outside 6 km EW jammer envelope.",
        nodeId,
      };
    }
  }

  if (effector === "DIRECTED_ENERGY_HEL" && distToEffector > 3000) {
    return {
      authorized: false,
      reason: `OUT_OF_ENVELOPE: Range ${Math.round(distToEffector)} m exceeds 3,000 m 30 kW HEL limit.`,
      nodeId,
    };
  }

  if (effector === "HARD_KILL_VLS_MISSILE" && distToEffector > 10000) {
    return {
      authorized: false,
      reason: "OUT_OF_ENVELOPE: Target beyond 10 km SkyKnight VLS range.",
      nodeId,
    };
  }

  if (effector === "HARD_KILL_35MM_CIWS") {
    if (effectorNode.ammo < 12) {
      return {
        authorized: false,
        reason: "WINCHESTER: CIWS burst requires 12 rounds.",
        nodeId,
      };
    }
    if (distToEffector > 4000) {
      return {
        authorized: false,
        reason: `OUT_OF_ENVELOPE: Range ${Math.round(distToEffector)} m exceeds 4,000 m 35 mm AHEAD limit.`,
        nodeId,
      };
    }
  }

  return { authorized: true, reason: roe.reason, nodeId };
}

function createInitialForecast(): BatteryCounterfactualForecast {
  return {
    unmitigatedCoverageLossPct: 0,
    earliestBreachSeconds: 99,
    predictedBreachNodeId: null,
    breachProbability: 0,
    terrainMaskEtaSeconds: 99,
    collateralHouseId: -1,
    recommendedEngageWindowS: [0, 15],
  };
}

function createInitialTelemetry(): TelemetrySlice {
  const nodes = createDefaultBatteryNodes();
  return {
    ready: false,
    waveNumber: 1,
    scenarioId: "SEAD_RAID",
    nodes,
    extraNodes: [],
    tracks: [],
    tewaByTrack: {},
    forecast: createInitialForecast(),
    conformal: {
      targetCoverage: 0.9,
      liveEmpiricalCoverage: 0.9,
      globalAlphaT: 0.1,
      cusumAlertActive: false,
      perTrack: {},
    },
    mctsPlan: {
      bestPlanSurvivalPct: 100,
      doNothingSurvivalPct: 100,
      survivalDeltaPct: 0,
      rolloutsExecuted: 0,
      computeMs: 0,
      nodeThreatPressures: [0, 0, 0, 0, 0, 0],
      topBranches: [],
      perTrack: {},
    },
    shadowWhatIf: null,
    topParticleNeff: 0,
    rlStats: {
      totalDefenseSpendInr: 0,
      destroyedThreatValueInr: 0,
      costExchangeRatio: 0,
      killsRecorded: 0,
      costPerKillSparkline: [],
    },
    rlRecByTrack: {},
    logs: [],
    bda: {
      ekfRmseM: 0,
      avgMissDistanceM: null,
      threatsNeutralized: 0,
      totalHostiles: 0,
      nodesDestroyed: 0,
      datalinkLatencyMs: 20,
    },
    activeLaserTargetIdx: -1,
    activeJammerTargetIdx: -1,
    civilAircraft: [],
    envFeed: null,
    waveSummary: null,
    timelineEvents: [],
  };
}

function createInitialDataSources(nowMs: number): Record<DataSourceId, DataSourceHealth> {
  const make = (
    id: DataSourceId,
    label: string,
    expectedIntervalMs: number
  ): DataSourceHealth => ({
    id,
    label,
    status: "LIVE",
    lastUpdatedMs: nowMs,
    expectedIntervalMs,
    staleThresholdMs: expectedIntervalMs * 2,
    isStale: false,
  });

  return {
    "wasm-kernel": make("wasm-kernel", "C++20 Wasm Kernel", 1000),
    "environment-weather": make("environment-weather", "Raipur Met Feed", 60000),
    "adsb-iff": make("adsb-iff", "ADS-B / IFF Feed", 15000),
    "ai-triage": make("ai-triage", "AI Triage", 30000),
    "ai-assess": make("ai-assess", "AI Tactical Assess", 30000),
    "onnx-doctrine": make("onnx-doctrine", "ONNX Doctrine Classifier", 30000),
  };
}

function deriveTimelineMode(
  offsetSec: number,
  whatIfActive: boolean
): TimelineMode {
  if (whatIfActive) return "WHAT-IF";
  if (offsetSec < -0.05) return "HISTORICAL";
  if (offsetSec > 0.05) return "PREDICTED";
  return "LIVE";
}

function toOmnibarKey(entity: SingleSelectedEntity): string {
  return `${entity.kind}:${String(entity.id)}`;
}

function computeTopActiveTrack(
  tracks: FusedTrack[],
  tewaByTrack: Record<number, TrackTewaAssessment>,
  nodes: Record<NodeId, BatteryNodeState>
): { track: FusedTrack; candidate: TopThreatCandidate } | null {
  const active = tracks.filter((t) => t.targetStatusObs !== 2);
  if (active.length === 0) return null;

  const sorted = [...active].sort((a, b) => {
    const scoreA = tewaByTrack[a.id]?.cascadeScore ?? 0;
    const scoreB = tewaByTrack[b.id]?.cascadeScore ?? 0;
    if (Math.abs(scoreB - scoreA) > 1e-6) return scoreB - scoreA;
    const cpaA = tewaByTrack[a.id]?.tCpaSeconds ?? 999;
    const cpaB = tewaByTrack[b.id]?.tCpaSeconds ?? 999;
    if (Math.abs(cpaA - cpaB) > 1e-6) return cpaA - cpaB;
    return a.id - b.id;
  });

  const top = sorted[0];
  const tewa = tewaByTrack[top.id];
  const threatenedNode = tewa
    ? nodes[tewa.primaryThreatenedNode]
    : undefined;

  return {
    track: top,
    candidate: {
      trackId: top.id,
      label: formatTrackLabel(top.id),
      tCpaSeconds: tewa?.tCpaSeconds ?? 99,
      cascadeScore: tewa?.cascadeScore ?? 0,
      threatenedNodeCode: threatenedNode?.code ?? "NODE-06",
    },
  };
}

function nextId(prefix: string, seq: number): string {
  return `${prefix}-${seq}`;
}

export interface ArmEffectorResult {
  armed: boolean;
  reason: string;
}

export interface ConfirmEffectorResult {
  authorized: boolean;
  reason: string;
}

export interface C2StoreState {
  // Selection & Inspector
  selectedEntity: SelectedEntity | null;
  selectionSource: SelectionSource | null;
  operatorClearedSelection: boolean;
  inspectorPinned: boolean;
  inspectorCollapsed: boolean;
  inspectorTab: InspectorTabId;
  pendingTopThreat: TopThreatCandidate | null;
  highlightedSensor: {
    id: string;
    nodeId: NodeId;
    modality: SensorModality;
  } | null;
  recentOmnibarIds: string[];

  // Arm-then-confirm Effectors & Audit Trail
  armedEffector: ArmedEffectorState | null;
  roeVetoNotice: {
    effector: ArmableEffectorKey;
    trackId: number;
    reason: string;
    timestampMs: number;
  } | null;
  auditTrail: OperatorAuditEntry[];

  // Bidirectional Timeline [-60, +15]
  timelineOffsetSec: number;
  timelineMode: TimelineMode;

  // Spatial Chrome & Overlays
  activeDrawer: ToolDrawerId | null;
  omnibarOpen: boolean;
  hotkeysOpen: boolean;
  legendExpanded: boolean;
  legendDismissedOnce: boolean;
  notificationCenterOpen: boolean;
  pendingRedTeamConfirm: RedTeamConfirmationAction | null;
  contextMenu: ContextMenuState;
  hoverEntity: HoverEntityState | null;

  // PiP Pod
  pip: PipLayoutState;

  // Layers & Perf
  layers: LayerVisibilityState;
  perf: PerfState;

  // System Health & Notifications
  health: SystemHealthState;
  activeCriticalCallout: NotificationItem | null;
  activeToasts: NotificationItem[];
  notificationHistory: NotificationItem[];
  lastCriticalShownAtMs: number;

  // Simulation / Scene Controls
  paused: boolean;
  timeScale: 0.25 | 0.5 | 1 | 2;
  timeOfDay: TimeOfDay;
  opticalMode: OpticalShaderMode;
  cameraPov: CameraPovId;
  autoEngage: boolean;
  audioMuted: boolean;
  locale: Locale;

  // Throttled Slices (10 Hz countdown, 4 Hz telemetry, AI)
  countdown: CountdownSlice;
  telemetry: TelemetrySlice;
  ai: AiIntelligenceSlice;

  // Internal sequence counter
  _seq: number;

  // Actions — Selection & Inspector
  selectEntity: (
    entity: SelectedEntity | null,
    source?: SelectionSource,
    nowMs?: number
  ) => void;
  toggleMultiSelectItem: (item: MultiSelectItem, nowMs?: number) => void;
  acceptPendingTopThreat: (nowMs?: number) => void;
  dismissPendingTopThreat: () => void;
  toggleInspectorPin: () => void;
  setInspectorCollapsed: (collapsed: boolean) => void;
  setInspectorTab: (tab: InspectorTabId) => void;
  setHighlightedSensor: (
    sensor: { id: string; nodeId: NodeId; modality: SensorModality } | null
  ) => void;

  // Actions — Effector Arm-Then-Confirm & Audit
  armEffector: (
    effector: ArmableEffectorKey,
    trackId?: number,
    nowMs?: number
  ) => ArmEffectorResult;
  confirmArmedEffector: (
    executeEngage: (
      trackId: number,
      effector: EffectorAction
    ) => { authorized: boolean; reason: string },
    nowMs?: number
  ) => ConfirmEffectorResult;
  disarmEffector: (
    reason: "ESC" | "TIMEOUT" | "SELECTION_CHANGE" | "AUTO_DISARM" | "MANUAL",
    nowMs?: number,
    detailReason?: string
  ) => void;
  recordAuditEntry: (
    entry: Omit<OperatorAuditEntry, "id" | "timestampIso" | "operatorMode">,
    nowMs?: number
  ) => OperatorAuditEntry;

  // Actions — Timeline
  setTimelineOffsetSec: (offsetSec: number) => void;
  returnToLive: () => void;

  // Actions — Drawers, Overlays & Escape Layer-Peel
  toggleDrawer: (drawerId: ToolDrawerId, nowMs?: number) => void;
  closeDrawer: () => void;
  setOmnibarOpen: (open: boolean, nowMs?: number) => void;
  setHotkeysOpen: (open: boolean, nowMs?: number) => void;
  setLegendExpanded: (expanded: boolean, nowMs?: number) => void;
  dismissLegendOnce: () => void;
  setNotificationCenterOpen: (open: boolean, nowMs?: number) => void;
  setPendingRedTeamConfirm: (action: RedTeamConfirmationAction | null) => void;
  openContextMenu: (menu: Omit<ContextMenuState, "open">) => void;
  closeContextMenu: () => void;
  setHoverEntity: (hover: HoverEntityState | null) => void;
  handleEscape: (nowMs?: number) => boolean;

  // Actions — PiP, Layers & Perf
  setPipCorner: (corner: PipCorner) => void;
  togglePipExpanded: () => void;
  setPipMinimized: (minimized: boolean) => void;
  setPipMode: (mode: PipMode) => void;
  setDazzleAnnouncement: (message: string | null) => void;
  toggleLayer: (layer: keyof LayerVisibilityState) => void;
  setLayer: (layer: keyof LayerVisibilityState, visible: boolean) => void;
  setPerfState: (tier: PerfTier, fps: number) => void;

  // Actions — Notifications & Health
  pushNotification: (
    input: {
      tier: NotificationTier;
      title: string;
      message: string;
      sourceKey: string;
      entityRef?: SingleSelectedEntity;
      simTimeSec?: number;
    },
    nowMs?: number
  ) => NotificationItem;
  acknowledgeNotification: (id: string, nowMs?: number) => void;
  pruneExpiredToasts: (nowMs?: number) => void;
  exportNotificationsJson: () => string;
  clearNotificationHistory: () => void;
  markSourceUpdated: (
    sourceId: DataSourceId,
    status?: DataSourceHealth["status"],
    nowMs?: number
  ) => void;
  markSourceError: (
    sourceId: DataSourceId,
    errorMessage: string,
    nowMs?: number
  ) => void;
  refreshStaleness: (nowMs?: number) => void;
  setWebglContextLost: (lost: boolean) => void;
  setEdgeOnly: (edgeOnly: boolean) => void;
  setKernelError: (error: string | null) => void;
  setPanelError: (
    panel: ToolDrawerId | "inspector" | "whatif",
    error: string | null
  ) => void;

  // Actions — Simulation / Scene Controls
  setPaused: (paused: boolean) => void;
  setTimeScale: (scale: 0.25 | 0.5 | 1 | 2) => void;
  setTimeOfDay: (tod: TimeOfDay) => void;
  setOpticalMode: (mode: OpticalShaderMode) => void;
  setCameraPov: (pov: CameraPovId) => void;
  setAutoEngage: (autoEngage: boolean) => void;
  setAudioMuted: (muted: boolean) => void;
  toggleAudioMuted: () => void;
  setLocale: (locale: Locale) => void;

  // Actions — Throttled Slice Sync (10 Hz / 4 Hz / AI)
  syncCountdownSlice: (
    payload: Partial<CountdownSlice> & { simTimeSec: number },
    nowMs?: number
  ) => void;
  syncTelemetrySlice: (payload: Partial<TelemetrySlice>, nowMs?: number) => void;
  updateAiSlice: (payload: Partial<AiIntelligenceSlice>) => void;
  toggleBriefExpanded: (trackId: number) => void;
  setHighlightedCitation: (citation: string | null) => void;
}

export const createC2Store = () =>
  create<C2StoreState>()((set, get) => {
    const initNow = Date.now();
    return {
      selectedEntity: null,
      selectionSource: null,
      operatorClearedSelection: false,
      inspectorPinned: false,
      inspectorCollapsed: false,
      inspectorTab: "overview",
      pendingTopThreat: null,
      highlightedSensor: null,
      recentOmnibarIds: [],

      armedEffector: null,
      roeVetoNotice: null,
      auditTrail: [],

      timelineOffsetSec: 0,
      timelineMode: "LIVE",

      activeDrawer: null,
      omnibarOpen: false,
      hotkeysOpen: false,
      legendExpanded: true,
      legendDismissedOnce: false,
      notificationCenterOpen: false,
      pendingRedTeamConfirm: null,
      contextMenu: {
        open: false,
        screenX: 0,
        screenY: 0,
        entity: null,
        worldPos: null,
      },
      hoverEntity: null,

      pip: {
        corner: "bottom-right",
        expanded: false,
        minimized: false,
        mode: "DRONE_FPV",
        lastDazzleAnnouncement: null,
      },

      layers: {
        radarCones: true,
        viewshedShadow: true,
        historyTrails: true,
        beliefClouds: true,
        predictedPaths: true,
        civilianHouses: true,
        civilTraffic: true,
        groundTruthBda: false,
        declutterLabels: true,
      },

      perf: {
        tier: 0,
        fps: 60,
        particleBudget: 2048,
        ghostSamplingStep: 1,
        pipFpsCap: 60,
        degraded: false,
      },

      health: {
        kernelReady: false,
        kernelError: null,
        webglContextLost: false,
        edgeOnly: false,
        datalinkLatencyMs: 20,
        sources: createInitialDataSources(initNow),
        panelErrors: {},
      },

      activeCriticalCallout: null,
      activeToasts: [],
      notificationHistory: [],
      lastCriticalShownAtMs: -Infinity,

      paused: false,
      timeScale: 1,
      timeOfDay: 0,
      opticalMode: "TACTICAL",
      cameraPov: "OVERVIEW",
      autoEngage: false,
      audioMuted: true,
      locale: "en-IN",

      countdown: {
        simTimeSec: 0,
        waveCountdownSec: null,
        armedRemainingMs: 0,
        trackCountdowns: {},
      },
      telemetry: createInitialTelemetry(),
      ai: {
        triageByTrack: {},
        assessByTrack: {},
        doctrineByTrack: {},
        assessLoading: false,
        whatIfQuery: "",
        whatIfMeta: null,
        whatIfLoading: false,
        briefExpandedByTrack: {},
        highlightedCitation: null,
      },

      _seq: 0,

      selectEntity: (entity, source = "manual", nowMs) => {
        const state = get();
        const prevArmed = state.armedEffector;
        const nextTrackId = entity?.kind === "track" ? entity.id : null;
        if (prevArmed && prevArmed.trackId !== nextTrackId) {
          state.disarmEffector("SELECTION_CHANGE", nowMs);
        }

        if (entity !== null && source === "manual") {
          uxTelemetry.recordSelect(entity.kind, nowMs);
        }

        set((curr) => {
          let recent = curr.recentOmnibarIds;
          if (entity && entity.kind !== "multi") {
            const key = toOmnibarKey(entity);
            recent = [key, ...recent.filter((k) => k !== key)].slice(0, 8);
          }

          const clearTopThreat =
            entity?.kind === "track" &&
            curr.pendingTopThreat?.trackId === entity.id;

          return {
            selectedEntity: entity,
            selectionSource: entity ? source : null,
            operatorClearedSelection: entity === null && source === "manual",
            inspectorCollapsed: entity ? false : curr.inspectorCollapsed,
            pendingTopThreat: clearTopThreat ? null : curr.pendingTopThreat,
            roeVetoNotice: null,
            recentOmnibarIds: recent,
          };
        });
      },

      toggleMultiSelectItem: (item, nowMs) => {
        const state = get();
        const current = state.selectedEntity;

        const resolveSingle = (entry: MultiSelectItem): SingleSelectedEntity => {
          if (entry.kind === "sensor") {
            const desc = SENSOR_CATALOG.find((s) => s.id === String(entry.id));
            return {
              kind: "sensor",
              id: String(entry.id),
              nodeId: desc?.nodeId ?? "RADAR_XTAR3D",
              modality: desc?.modality ?? "RADAR",
            };
          }
          return entry as SingleSelectedEntity;
        };

        if (!current) {
          state.selectEntity(resolveSingle(item), "manual", nowMs);
          return;
        }

        let items: MultiSelectItem[] = [];
        if (current.kind === "multi") {
          items = [...current.items];
        } else {
          items = [{ kind: current.kind, id: current.id }];
        }

        const existsIdx = items.findIndex(
          (x) => x.kind === item.kind && x.id === item.id
        );
        if (existsIdx >= 0) {
          items.splice(existsIdx, 1);
        } else {
          items.push(item);
        }

        if (items.length === 0) {
          state.selectEntity(null, "manual", nowMs);
          return;
        }

        if (items.length === 1) {
          state.selectEntity(resolveSingle(items[0]), "manual", nowMs);
          return;
        }

        state.selectEntity({ kind: "multi", items }, "manual", nowMs);
      },

      acceptPendingTopThreat: (nowMs) => {
        const pending = get().pendingTopThreat;
        if (!pending) return;
        get().selectEntity({ kind: "track", id: pending.trackId }, "manual", nowMs);
        set({ pendingTopThreat: null });
      },

      dismissPendingTopThreat: () => {
        set({ pendingTopThreat: null });
      },

      toggleInspectorPin: () => {
        set((s) => ({ inspectorPinned: !s.inspectorPinned }));
      },

      setInspectorCollapsed: (collapsed) => {
        set({ inspectorCollapsed: collapsed });
      },

      setInspectorTab: (tab) => {
        set({ inspectorTab: tab });
      },

      setHighlightedSensor: (sensor) => {
        set({ highlightedSensor: sensor });
      },

      recordAuditEntry: (entry, nowMs = Date.now()) => {
        const seq = get()._seq + 1;
        const full: OperatorAuditEntry = {
          ...entry,
          id: nextId("audit", seq),
          timestampIso: new Date(nowMs).toISOString(),
          operatorMode: "STANDARD",
        };
        set((s) => ({
          _seq: seq,
          auditTrail: [...s.auditTrail, full],
        }));
        return full;
      },

      armEffector: (effector, explicitTrackId, nowMs = Date.now()) => {
        const state = get();
        const targetTrackId =
          explicitTrackId ??
          (state.selectedEntity?.kind === "track"
            ? state.selectedEntity.id
            : undefined);

        const clearPriorArmedIfAny = (reasonText: string) => {
          if (get().armedEffector !== null) {
            get().disarmEffector("AUTO_DISARM", nowMs, reasonText);
          } else {
            set((curr) => ({
              countdown: {
                ...curr.countdown,
                armedRemainingMs: 0,
              },
            }));
          }
        };

        if (targetTrackId === undefined) {
          const reason = "NO_TRACK: Select a track before arming an effector.";
          clearPriorArmedIfAny(reason);
          get().recordAuditEntry(
            {
              simTimeSec: get().countdown.simTimeSec,
              action: "ROE_VETO",
              effector,
              nodeId: EFFECTOR_TO_NODE_ID[effector],
              authorized: false,
              reason,
            },
            nowMs
          );
          set({
            roeVetoNotice: {
              effector,
              trackId: -1,
              reason,
              timestampMs: nowMs,
            },
          });
          return { armed: false, reason };
        }

        const track = state.telemetry.tracks.find((t) => t.id === targetTrackId);
        if (!track) {
          const reason = `NO_TRACK: Track ${formatTrackLabel(targetTrackId)} is not active.`;
          clearPriorArmedIfAny(reason);
          get().recordAuditEntry(
            {
              simTimeSec: get().countdown.simTimeSec,
              action: "ROE_VETO",
              trackId: targetTrackId,
              effector,
              nodeId: EFFECTOR_TO_NODE_ID[effector],
              authorized: false,
              reason,
            },
            nowMs
          );
          set({
            roeVetoNotice: {
              effector,
              trackId: targetTrackId,
              reason,
              timestampMs: nowMs,
            },
          });
          return { armed: false, reason };
        }

        const roe = evaluateEffectorRoe({
          track,
          effector,
          nodes: state.telemetry.nodes,
          forecast: state.telemetry.forecast,
          selectedTrackId:
            state.selectedEntity?.kind === "track"
              ? state.selectedEntity.id
              : undefined,
          operatorApproved: true,
        });

        if (!roe.authorized) {
          clearPriorArmedIfAny(roe.reason);
          get().recordAuditEntry(
            {
              simTimeSec: get().countdown.simTimeSec,
              action: "ROE_VETO",
              trackId: targetTrackId,
              effector,
              nodeId: roe.nodeId,
              authorized: false,
              reason: roe.reason,
            },
            nowMs
          );
          set({
            roeVetoNotice: {
              effector,
              trackId: targetTrackId,
              reason: roe.reason,
              timestampMs: nowMs,
            },
          });
          get().pushNotification(
            {
              tier: "warning",
              title: "ROE Veto",
              message: `${formatTrackLabel(targetTrackId)}: ${roe.reason}`,
              sourceKey: `roe-veto-${targetTrackId}-${effector}`,
              entityRef: { kind: "track", id: targetTrackId },
            },
            nowMs
          );
          return { armed: false, reason: roe.reason };
        }

        const armedState: ArmedEffectorState = {
          effector,
          trackId: targetTrackId,
          armedAtMs: nowMs,
          expiresAtMs: nowMs + ARM_DURATION_MS,
          remainingMs: ARM_DURATION_MS,
          roeAuthorized: true,
          roeReason: roe.reason,
        };

        state.recordAuditEntry(
          {
            simTimeSec: state.countdown.simTimeSec,
            action: "ARM",
            trackId: targetTrackId,
            effector,
            nodeId: roe.nodeId,
            authorized: true,
            reason: `Armed ${effector} for 4s confirmation`,
          },
          nowMs
        );
        uxTelemetry.recordFirstAction(`arm:${effector}`, nowMs);

        set((curr) => ({
          armedEffector: armedState,
          roeVetoNotice: null,
          countdown: {
            ...curr.countdown,
            armedRemainingMs: ARM_DURATION_MS,
          },
        }));

        return { armed: true, reason: roe.reason };
      },

      confirmArmedEffector: (executeEngage, nowMs = Date.now()) => {
        const state = get();
        const armed = state.armedEffector;
        if (!armed) {
          return {
            authorized: false,
            reason: "NOT_ARMED: Arm an effector first before confirming.",
          };
        }

        if (nowMs >= armed.expiresAtMs) {
          state.disarmEffector("TIMEOUT", nowMs);
          return {
            authorized: false,
            reason: "ARM_EXPIRED: 4-second arming window elapsed.",
          };
        }

        const track = state.telemetry.tracks.find((t) => t.id === armed.trackId);
        if (!track) {
          const reason = "NO_TRACK: Target no longer active.";
          state.disarmEffector("AUTO_DISARM", nowMs, reason);
          return { authorized: false, reason };
        }

        const roe = evaluateEffectorRoe({
          track,
          effector: armed.effector,
          nodes: state.telemetry.nodes,
          forecast: state.telemetry.forecast,
          selectedTrackId:
            state.selectedEntity?.kind === "track"
              ? state.selectedEntity.id
              : undefined,
          operatorApproved: true,
        });

        if (!roe.authorized) {
          state.disarmEffector("AUTO_DISARM", nowMs, roe.reason);
          set({
            roeVetoNotice: {
              effector: armed.effector,
              trackId: armed.trackId,
              reason: roe.reason,
              timestampMs: nowMs,
            },
          });
          return { authorized: false, reason: roe.reason };
        }

        const execResult = executeEngage(armed.trackId, armed.effector);

        state.recordAuditEntry(
          {
            simTimeSec: state.countdown.simTimeSec,
            action: "CONFIRM",
            trackId: armed.trackId,
            effector: armed.effector,
            nodeId: roe.nodeId,
            authorized: execResult.authorized,
            reason: execResult.reason,
          },
          nowMs
        );

        set((curr) => ({
          armedEffector: null,
          countdown: {
            ...curr.countdown,
            armedRemainingMs: 0,
          },
          pip:
            armed.effector === "OPTICAL_DAZZLE" && execResult.authorized
              ? {
                  ...curr.pip,
                  lastDazzleAnnouncement: `OPTICAL DAZZLE BLIND · ${formatTrackLabel(armed.trackId)}`,
                }
              : curr.pip,
        }));

        return execResult;
      },

      disarmEffector: (reason, nowMs = Date.now(), detailReason) => {
        const state = get();
        const armed = state.armedEffector;
        if (!armed) return;

        const action: OperatorAuditAction =
          reason === "AUTO_DISARM" ? "AUTO_DISARM" : "DISARM";
        state.recordAuditEntry(
          {
            simTimeSec: state.countdown.simTimeSec,
            action,
            trackId: armed.trackId,
            effector: armed.effector,
            nodeId: EFFECTOR_TO_NODE_ID[armed.effector],
            authorized: false,
            reason: detailReason ?? `Disarmed (${reason})`,
          },
          nowMs
        );

        set((curr) => ({
          armedEffector: null,
          countdown: {
            ...curr.countdown,
            armedRemainingMs: 0,
          },
        }));
      },

      setTimelineOffsetSec: (offsetSec) => {
        if (!Number.isFinite(offsetSec)) return;
        const clamped = Math.max(-60, Math.min(15, offsetSec));
        set((curr) => {
          const whatIfActive =
            curr.ai.whatIfMeta !== null || Boolean(curr.telemetry.shadowWhatIf?.active);
          return {
            timelineOffsetSec: clamped,
            timelineMode: deriveTimelineMode(clamped, whatIfActive),
          };
        });
      },

      returnToLive: () => {
        set((curr) => {
          const whatIfActive =
            curr.ai.whatIfMeta !== null || Boolean(curr.telemetry.shadowWhatIf?.active);
          return {
            timelineOffsetSec: 0,
            timelineMode: deriveTimelineMode(0, whatIfActive),
          };
        });
      },

      toggleDrawer: (drawerId, nowMs) => {
        const current = get().activeDrawer;
        const next = current === drawerId ? null : drawerId;
        if (next !== null) {
          uxTelemetry.recordPanelOpen(next, nowMs);
        }
        set({ activeDrawer: next });
      },

      closeDrawer: () => {
        set({ activeDrawer: null });
      },

      setOmnibarOpen: (open, nowMs) => {
        if (open) {
          uxTelemetry.recordPanelOpen("omnibar", nowMs);
        }
        set({ omnibarOpen: open });
      },

      setHotkeysOpen: (open, nowMs) => {
        if (open) {
          uxTelemetry.recordPanelOpen("hotkeys", nowMs);
        }
        set({ hotkeysOpen: open });
      },

      setLegendExpanded: (expanded, nowMs) => {
        if (expanded) {
          uxTelemetry.recordPanelOpen("legend", nowMs);
        }
        set((curr) => ({
          legendExpanded: expanded,
          legendDismissedOnce: !expanded ? true : curr.legendDismissedOnce,
        }));
      },

      dismissLegendOnce: () => {
        set({ legendExpanded: false, legendDismissedOnce: true });
      },

      setNotificationCenterOpen: (open, nowMs) => {
        if (open) {
          uxTelemetry.recordPanelOpen("notifications", nowMs);
        }
        set({ notificationCenterOpen: open });
      },

      setPendingRedTeamConfirm: (action) => {
        set({ pendingRedTeamConfirm: action });
      },

      openContextMenu: (menu) => {
        set({
          contextMenu: {
            ...menu,
            open: true,
          },
        });
      },

      closeContextMenu: () => {
        set((curr) => ({
          contextMenu: {
            ...curr.contextMenu,
            open: false,
          },
        }));
      },

      setHoverEntity: (hover) => {
        set({ hoverEntity: hover });
      },

      handleEscape: (nowMs) => {
        const s = get();
        if (s.omnibarOpen) {
          set({ omnibarOpen: false });
          return true;
        }
        if (s.hotkeysOpen) {
          set({ hotkeysOpen: false });
          return true;
        }
        if (s.contextMenu.open) {
          s.closeContextMenu();
          return true;
        }
        if (s.pendingRedTeamConfirm !== null) {
          set({ pendingRedTeamConfirm: null });
          return true;
        }
        if (s.notificationCenterOpen) {
          set({ notificationCenterOpen: false });
          return true;
        }
        if (s.armedEffector !== null) {
          s.disarmEffector("ESC", nowMs);
          return true;
        }
        if (s.activeDrawer !== null) {
          set({ activeDrawer: null });
          return true;
        }
        if (s.selectedEntity?.kind === "multi") {
          s.selectEntity(null, "manual", nowMs);
          return true;
        }
        return false;
      },

      setPipCorner: (corner) => {
        set((curr) => ({ pip: { ...curr.pip, corner } }));
      },

      togglePipExpanded: () => {
        set((curr) => ({
          pip: {
            ...curr.pip,
            expanded: !curr.pip.expanded,
            minimized: false,
          },
        }));
      },

      setPipMinimized: (minimized) => {
        set((curr) => ({
          pip: {
            ...curr.pip,
            minimized,
            expanded: minimized ? false : curr.pip.expanded,
          },
        }));
      },

      setPipMode: (mode) => {
        set((curr) => ({ pip: { ...curr.pip, mode } }));
      },

      setDazzleAnnouncement: (message) => {
        set((curr) => ({
          pip: { ...curr.pip, lastDazzleAnnouncement: message },
        }));
      },

      toggleLayer: (layer) => {
        set((curr) => ({
          layers: {
            ...curr.layers,
            [layer]: !curr.layers[layer],
          },
        }));
      },

      setLayer: (layer, visible) => {
        set((curr) => ({
          layers: {
            ...curr.layers,
            [layer]: visible,
          },
        }));
      },

      setPerfState: (tier, fps) => {
        const particleBudget: 2048 | 1024 | 512 =
          tier === 0 ? 2048 : tier === 1 ? 1024 : 512;
        const ghostSamplingStep: 1 | 2 = tier >= 3 ? 2 : 1;
        const pipFpsCap: 60 | 15 = tier >= 4 ? 15 : 60;
        set({
          perf: {
            tier,
            fps,
            particleBudget,
            ghostSamplingStep,
            pipFpsCap,
            degraded: tier > 0,
          },
        });
      },

      pushNotification: (input, nowMs = Date.now()) => {
        const state = get();
        const simTimeSec = input.simTimeSec ?? state.countdown.simTimeSec;
        const timestampIso = new Date(nowMs).toISOString();

        if (input.tier === "critical") {
          const activeCrit = state.activeCriticalCallout;
          if (activeCrit && activeCrit.sourceKey === input.sourceKey) {
            const updatedCrit: NotificationItem = {
              ...activeCrit,
              message: input.message,
              timestampIso,
              simTimeSec,
              coalescedCount: activeCrit.coalescedCount + 1,
            };
            set((curr) => ({
              activeCriticalCallout: updatedCrit,
              notificationHistory: curr.notificationHistory.map((item) =>
                item.id === activeCrit.id ? updatedCrit : item
              ),
            }));
            return updatedCrit;
          }

          const withinRateLimit =
            nowMs - state.lastCriticalShownAtMs < CRITICAL_COALESCE_WINDOW_MS;

          if (withinRateLimit) {
            const existingInHistory = state.notificationHistory.find(
              (item) =>
                item.tier === "critical" &&
                item.sourceKey === input.sourceKey &&
                !item.acknowledged
            );
            if (existingInHistory) {
              const coalesced: NotificationItem = {
                ...existingInHistory,
                message: input.message,
                timestampIso,
                simTimeSec,
                coalescedCount: existingInHistory.coalescedCount + 1,
              };
              set((curr) => ({
                notificationHistory: curr.notificationHistory.map((it) =>
                  it.id === existingInHistory.id ? coalesced : it
                ),
              }));
              return coalesced;
            }

            const seq = state._seq + 1;
            const queued: NotificationItem = {
              id: nextId("notif", seq),
              tier: "critical",
              title: input.title,
              message: input.message,
              timestampIso,
              simTimeSec,
              sourceKey: input.sourceKey,
              coalescedCount: 1,
              acknowledged: false,
              appearedAtMs: nowMs,
              expiresAtMs: null,
              entityRef: input.entityRef,
            };
            set((curr) => ({
              _seq: seq,
              notificationHistory: [queued, ...curr.notificationHistory],
            }));
            return queued;
          }

          const seq = state._seq + 1;
          const created: NotificationItem = {
            id: nextId("notif", seq),
            tier: "critical",
            title: input.title,
            message: input.message,
            timestampIso,
            simTimeSec,
            sourceKey: input.sourceKey,
            coalescedCount: 1,
            acknowledged: false,
            appearedAtMs: nowMs,
            expiresAtMs: null,
            entityRef: input.entityRef,
          };
          set((curr) => ({
            _seq: seq,
            activeCriticalCallout: created,
            lastCriticalShownAtMs: nowMs,
            notificationHistory: [created, ...curr.notificationHistory],
          }));
          return created;
        }

        // Warning (6s) or Info (4s) toast coalescing
        const ttl =
          input.tier === "warning"
            ? WARNING_TOAST_DURATION_MS
            : INFO_TOAST_DURATION_MS;
        const existingToast = state.activeToasts.find(
          (t) =>
            t.tier === input.tier &&
            t.sourceKey === input.sourceKey &&
            (t.expiresAtMs === null || t.expiresAtMs > nowMs)
        );

        if (existingToast) {
          const updatedToast: NotificationItem = {
            ...existingToast,
            title: input.title,
            message: input.message,
            timestampIso,
            simTimeSec,
            coalescedCount: existingToast.coalescedCount + 1,
            expiresAtMs: nowMs + ttl,
          };
          set((curr) => ({
            activeToasts: curr.activeToasts.map((t) =>
              t.id === existingToast.id ? updatedToast : t
            ),
            notificationHistory: curr.notificationHistory.map((t) =>
              t.id === existingToast.id ? updatedToast : t
            ),
          }));
          return updatedToast;
        }

        const seq = state._seq + 1;
        const created: NotificationItem = {
          id: nextId("notif", seq),
          tier: input.tier,
          title: input.title,
          message: input.message,
          timestampIso,
          simTimeSec,
          sourceKey: input.sourceKey,
          coalescedCount: 1,
          acknowledged: false,
          appearedAtMs: nowMs,
          expiresAtMs: nowMs + ttl,
          entityRef: input.entityRef,
        };

        set((curr) => ({
          _seq: seq,
          activeToasts: [created, ...curr.activeToasts],
          notificationHistory: [created, ...curr.notificationHistory],
        }));
        return created;
      },

      acknowledgeNotification: (id, nowMs = Date.now()) => {
        const state = get();
        const target =
          state.activeCriticalCallout?.id === id
            ? state.activeCriticalCallout
            : state.notificationHistory.find((n) => n.id === id);

        if (target && !target.acknowledged) {
          uxTelemetry.recordAlertAck(target.appearedAtMs, nowMs);
        }

        set((curr) => ({
          activeCriticalCallout:
            curr.activeCriticalCallout?.id === id
              ? null
              : curr.activeCriticalCallout,
          activeToasts: curr.activeToasts.filter((t) => t.id !== id),
          notificationHistory: curr.notificationHistory.map((item) =>
            item.id === id
              ? { ...item, acknowledged: true, acknowledgedAtMs: nowMs }
              : item
          ),
        }));
      },

      pruneExpiredToasts: (nowMs = Date.now()) => {
        set((curr) => ({
          activeToasts: curr.activeToasts.filter(
            (t) => t.expiresAtMs === null || t.expiresAtMs > nowMs
          ),
        }));
      },

      exportNotificationsJson: () => {
        return JSON.stringify(get().notificationHistory, null, 2);
      },

      clearNotificationHistory: () => {
        set({
          activeCriticalCallout: null,
          activeToasts: [],
          notificationHistory: [],
        });
      },

      markSourceUpdated: (sourceId, status = "LIVE", nowMs = Date.now()) => {
        set((curr) => {
          const prev = curr.health.sources[sourceId];
          if (!prev) return curr;
          return {
            health: {
              ...curr.health,
              sources: {
                ...curr.health.sources,
                [sourceId]: {
                  ...prev,
                  status,
                  lastUpdatedMs: nowMs,
                  isStale: false,
                  cachedAtIso:
                    status === "CACHED"
                      ? new Date(nowMs).toISOString()
                      : prev.cachedAtIso,
                  errorMessage: undefined,
                },
              },
            },
          };
        });
      },

      markSourceError: (sourceId, errorMessage, nowMs = Date.now()) => {
        set((curr) => {
          const prev = curr.health.sources[sourceId];
          if (!prev) return curr;
          return {
            health: {
              ...curr.health,
              sources: {
                ...curr.health.sources,
                [sourceId]: {
                  ...prev,
                  status: "DEGRADED",
                  isStale: nowMs - prev.lastUpdatedMs > prev.staleThresholdMs,
                  errorMessage,
                },
              },
            },
          };
        });
      },

      refreshStaleness: (nowMs = Date.now()) => {
        set((curr) => {
          const nextSources = { ...curr.health.sources };
          let changed = false;
          for (const key of Object.keys(nextSources) as DataSourceId[]) {
            const src = nextSources[key];
            const isStale = nowMs - src.lastUpdatedMs > src.staleThresholdMs;
            const nextStatus = isStale
              ? src.status === "OFFLINE" || src.status === "CACHED"
                ? src.status
                : "STALE"
              : src.status;
            if (isStale !== src.isStale || nextStatus !== src.status) {
              changed = true;
              nextSources[key] = {
                ...src,
                isStale,
                status: nextStatus,
              };
            }
          }
          if (!changed) return curr;
          return {
            health: {
              ...curr.health,
              sources: nextSources,
            },
          };
        });
      },

      setWebglContextLost: (lost) => {
        set((curr) => ({
          health: {
            ...curr.health,
            webglContextLost: lost,
          },
        }));
      },

      setEdgeOnly: (edgeOnly) => {
        set((curr) => ({
          health: {
            ...curr.health,
            edgeOnly,
          },
        }));
      },

      setKernelError: (error) => {
        set((curr) => ({
          health: {
            ...curr.health,
            kernelError: error,
          },
        }));
      },

      setPanelError: (panel, error) => {
        set((curr) => ({
          health: {
            ...curr.health,
            panelErrors: {
              ...curr.health.panelErrors,
              [panel]: error,
            },
          },
        }));
      },

      setPaused: (paused) => set({ paused }),
      setTimeScale: (timeScale) => set({ timeScale }),
      setTimeOfDay: (timeOfDay) => set({ timeOfDay }),
      setOpticalMode: (opticalMode) => set({ opticalMode }),
      setCameraPov: (cameraPov) => set({ cameraPov }),
      setAutoEngage: (autoEngage) => set({ autoEngage }),
      setAudioMuted: (audioMuted) => set({ audioMuted }),
      toggleAudioMuted: () => set((s) => ({ audioMuted: !s.audioMuted })),
      setLocale: (locale) => set({ locale }),

      syncCountdownSlice: (payload, nowMs = Date.now()) => {
        const state = get();
        const armed = state.armedEffector;
        let nextArmedRemainingMs = 0;

        if (armed) {
          const remaining = Math.max(0, armed.expiresAtMs - nowMs);
          if (remaining <= 0) {
            state.disarmEffector("TIMEOUT", nowMs);
          } else {
            const track = state.telemetry.tracks.find(
              (t) => t.id === armed.trackId
            );
            if (!track) {
              state.disarmEffector(
                "AUTO_DISARM",
                nowMs,
                "Track lost during arming window"
              );
            } else {
              const roe = evaluateEffectorRoe({
                track,
                effector: armed.effector,
                nodes: state.telemetry.nodes,
                forecast: state.telemetry.forecast,
                selectedTrackId:
                  state.selectedEntity?.kind === "track"
                    ? state.selectedEntity.id
                    : undefined,
                operatorApproved: true,
              });
              if (!roe.authorized) {
                state.disarmEffector("AUTO_DISARM", nowMs, roe.reason);
                state.pushNotification(
                  {
                    tier: "warning",
                    title: "Auto-Disarmed (ROE Veto)",
                    message: `${formatTrackLabel(armed.trackId)}: ${roe.reason}`,
                    sourceKey: `auto-disarm-${armed.trackId}-${armed.effector}`,
                    entityRef: { kind: "track", id: armed.trackId },
                  },
                  nowMs
                );
              } else {
                nextArmedRemainingMs = remaining;
              }
            }
          }
        }

        set((curr) => ({
          armedEffector: curr.armedEffector
            ? { ...curr.armedEffector, remainingMs: nextArmedRemainingMs }
            : null,
          countdown: {
            simTimeSec: payload.simTimeSec,
            waveCountdownSec:
              payload.waveCountdownSec !== undefined
                ? payload.waveCountdownSec
                : curr.countdown.waveCountdownSec,
            armedRemainingMs: nextArmedRemainingMs,
            trackCountdowns:
              payload.trackCountdowns ?? curr.countdown.trackCountdowns,
          },
        }));
      },

      syncTelemetrySlice: (payload, nowMs = Date.now()) => {
        const state = get();
        const mergedTelemetry: TelemetrySlice = {
          ...state.telemetry,
          ...payload,
        };

        // Update wasm-kernel source freshness & refresh staleness across all sources
        const prevSources = state.health.sources;
        const nextSources: Record<DataSourceId, DataSourceHealth> = {
          ...prevSources,
          "wasm-kernel": {
            ...prevSources["wasm-kernel"],
            status: mergedTelemetry.ready ? "LIVE" : "DEGRADED",
            lastUpdatedMs: nowMs,
            isStale: false,
          },
        };
        for (const key of Object.keys(nextSources) as DataSourceId[]) {
          if (key === "wasm-kernel") continue;
          const src = nextSources[key];
          const isStale = nowMs - src.lastUpdatedMs > src.staleThresholdMs;
          nextSources[key] = {
            ...src,
            isStale,
            status: isStale
              ? src.status === "OFFLINE" || src.status === "CACHED"
                ? src.status
                : "STALE"
              : src.status,
          };
        }

        // Auto-select & Jump Guard
        let nextSelectedEntity = state.selectedEntity;
        let nextSelectionSource = state.selectionSource;
        let nextPendingTopThreat = state.pendingTopThreat;

        const topResult = computeTopActiveTrack(
          mergedTelemetry.tracks,
          mergedTelemetry.tewaByTrack,
          mergedTelemetry.nodes
        );

        if (nextSelectedEntity === null) {
          if (
            topResult !== null &&
            !state.inspectorCollapsed &&
            !state.operatorClearedSelection
          ) {
            nextSelectedEntity = { kind: "track", id: topResult.track.id };
            nextSelectionSource = "auto";
            nextPendingTopThreat = null;
          } else {
            nextPendingTopThreat = topResult ? topResult.candidate : null;
          }
        } else if (nextSelectedEntity.kind === "track") {
          if (topResult !== null && topResult.track.id !== nextSelectedEntity.id) {
            // Never jump selection on re-ranking (including CPA tie-break or destroyed track); expose dock chip instead
            nextPendingTopThreat = topResult.candidate;
          } else {
            nextPendingTopThreat = null;
          }
        } else {
          // Non-track selection: keep pendingTopThreat up to date if an active threat exists
          nextPendingTopThreat = topResult ? topResult.candidate : null;
        }

        // Mid-arm ROE re-check on updated telemetry
        const armed = state.armedEffector;
        if (armed) {
          const armedTrack = mergedTelemetry.tracks.find(
            (t) => t.id === armed.trackId
          );
          if (!armedTrack) {
            state.disarmEffector(
              "AUTO_DISARM",
              nowMs,
              "Track lost during telemetry update"
            );
          } else {
            const roe = evaluateEffectorRoe({
              track: armedTrack,
              effector: armed.effector,
              nodes: mergedTelemetry.nodes,
              forecast: mergedTelemetry.forecast,
              selectedTrackId:
                nextSelectedEntity?.kind === "track"
                  ? nextSelectedEntity.id
                  : undefined,
              operatorApproved: true,
            });
            if (!roe.authorized) {
              state.disarmEffector("AUTO_DISARM", nowMs, roe.reason);
              state.pushNotification(
                {
                  tier: "warning",
                  title: "Auto-Disarmed (ROE Veto)",
                  message: `${formatTrackLabel(armed.trackId)}: ${roe.reason}`,
                  sourceKey: `auto-disarm-${armed.trackId}-${armed.effector}`,
                  entityRef: { kind: "track", id: armed.trackId },
                },
                nowMs
              );
            }
          }
        }

        const whatIfActive =
          state.ai.whatIfMeta !== null ||
          Boolean(mergedTelemetry.shadowWhatIf?.active);

        set((curr) => ({
          telemetry: mergedTelemetry,
          selectedEntity: nextSelectedEntity,
          selectionSource: nextSelectionSource,
          pendingTopThreat: nextPendingTopThreat,
          timelineMode: deriveTimelineMode(curr.timelineOffsetSec, whatIfActive),
          health: {
            ...curr.health,
            kernelReady: mergedTelemetry.ready,
            datalinkLatencyMs: mergedTelemetry.bda.datalinkLatencyMs,
            sources: nextSources,
          },
        }));
      },

      updateAiSlice: (payload) => {
        set((curr) => {
          const nextAi = { ...curr.ai, ...payload };
          const whatIfActive =
            nextAi.whatIfMeta !== null ||
            Boolean(curr.telemetry.shadowWhatIf?.active);
          return {
            ai: nextAi,
            timelineMode: deriveTimelineMode(curr.timelineOffsetSec, whatIfActive),
          };
        });
      },

      toggleBriefExpanded: (trackId) => {
        set((curr) => ({
          ai: {
            ...curr.ai,
            briefExpandedByTrack: {
              ...curr.ai.briefExpandedByTrack,
              [trackId]: !curr.ai.briefExpandedByTrack[trackId],
            },
          },
        }));
      },

      setHighlightedCitation: (citation) => {
        set((curr) => ({
          ai: {
            ...curr.ai,
            highlightedCitation: citation,
          },
        }));
      },
    };
  });

export const useC2Store = createC2Store();
