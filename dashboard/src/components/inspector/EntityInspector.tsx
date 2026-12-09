"use client";

import { useEffect, useRef, useState } from "react";
import {
  Button,
  Callout,
  Card,
  ProgressBar,
  Tab,
  Tabs,
  Tag,
} from "@blueprintjs/core";
import { useC2Store, evaluateEffectorRoe } from "@/store/c2Store";
import { getAffiliationForTrack, MilStdGlyph } from "@/components/MilStd2525d";
import type { TrackSensorEvidenceRow } from "@/engine/battlefieldSim";
import { t } from "@/i18n/strings";
import { CIVILIAN_HOUSES } from "@/engine/terrain";
import {
  SENSOR_CATALOG,
  type ArmableEffectorKey,
  type NodeId,
  type SingleSelectedEntity,
  type TimelineTickEvent,
} from "@/types/v51";
import {
  formatCountdownSec,
  formatDistanceM,
  formatInrCompact,
  formatIsoTimeUtc,
  formatNumberIn,
  formatPercent,
  formatSpeedMps,
  formatTrackLabel,
} from "@/utils/formatters";
import { ACTION_INR_COST } from "@/engine/rlPolicy";

export interface EntityInspectorProps {
  evidenceRows: TrackSensorEvidenceRow[];
  objectEvents: TimelineTickEvent[];
  reducedMotion: boolean;
  onArmOrConfirm: (effector: ArmableEffectorKey) => void;
  onFocusEntity: (entity: SingleSelectedEntity) => void;
  onJumpTimelineToSimSec: (simTimeSec: number) => void;
  onRetryAiAssess: () => void;
  onExportSelectedJson: () => void;
}

const NODE_CODES: readonly NodeId[] = [
  "RADAR_XTAR3D",
  "EOIR_HEL_MSU",
  "ESM_RF_JAMMER",
  "VLS_SKYKNIGHT",
  "CIWS_35MM_GUN",
  "C2_SKYMASTER",
];

const FOOTER_EFFECTORS: ReadonlyArray<{
  key: string;
  effector: ArmableEffectorKey;
  shortLabel: string;
}> = [
  { key: "1", effector: "OPTICAL_DAZZLE", shortLabel: "Dazzle" },
  { key: "2", effector: "DIRECTED_ENERGY_HEL", shortLabel: "HEL" },
  { key: "3", effector: "HARD_KILL_VLS_MISSILE", shortLabel: "VLS" },
  { key: "4", effector: "HARD_KILL_35MM_CIWS", shortLabel: "CIWS" },
];

export function EntityInspector({
  evidenceRows,
  objectEvents,
  reducedMotion,
  onArmOrConfirm,
  onFocusEntity,
  onJumpTimelineToSimSec,
  onRetryAiAssess,
  onExportSelectedJson,
}: EntityInspectorProps) {
  const locale = useC2Store((s) => s.locale);
  const selectedEntity = useC2Store((s) => s.selectedEntity);
  const selectionSource = useC2Store((s) => s.selectionSource);
  const inspectorPinned = useC2Store((s) => s.inspectorPinned);
  const inspectorCollapsed = useC2Store((s) => s.inspectorCollapsed);
  const inspectorTab = useC2Store((s) => s.inspectorTab);
  const pendingTopThreat = useC2Store((s) => s.pendingTopThreat);
  const armedEffector = useC2Store((s) => s.armedEffector);
  const roeVetoNotice = useC2Store((s) => s.roeVetoNotice);
  const auditTrail = useC2Store((s) => s.auditTrail);
  const highlightedSensor = useC2Store((s) => s.highlightedSensor);

  const ready = useC2Store((s) => s.telemetry.ready);
  const tracks = useC2Store((s) => s.telemetry.tracks);
  const nodes = useC2Store((s) => s.telemetry.nodes);
  const tewaByTrack = useC2Store((s) => s.telemetry.tewaByTrack);
  const forecast = useC2Store((s) => s.telemetry.forecast);
  const conformal = useC2Store((s) => s.telemetry.conformal);
  const mctsPlan = useC2Store((s) => s.telemetry.mctsPlan);
  const logs = useC2Store((s) => s.telemetry.logs);

  const countdownSimSec = useC2Store((s) => s.countdown.simTimeSec);
  const armedRemainingMs = useC2Store((s) => s.countdown.armedRemainingMs);
  const trackCountdowns = useC2Store((s) => s.countdown.trackCountdowns);

  const edgeOnly = useC2Store((s) => s.health.edgeOnly);
  const inspectorError = useC2Store((s) => s.health.panelErrors.inspector);

  const assessByTrack = useC2Store((s) => s.ai.assessByTrack);
  const doctrineByTrack = useC2Store((s) => s.ai.doctrineByTrack);
  const briefExpandedByTrack = useC2Store((s) => s.ai.briefExpandedByTrack);
  const highlightedCitation = useC2Store((s) => s.ai.highlightedCitation);

  const selectEntity = useC2Store((s) => s.selectEntity);
  const acceptPendingTopThreat = useC2Store((s) => s.acceptPendingTopThreat);
  const toggleInspectorPin = useC2Store((s) => s.toggleInspectorPin);
  const setInspectorCollapsed = useC2Store((s) => s.setInspectorCollapsed);
  const setInspectorTab = useC2Store((s) => s.setInspectorTab);
  const setHighlightedSensor = useC2Store((s) => s.setHighlightedSensor);
  const toggleBriefExpanded = useC2Store((s) => s.toggleBriefExpanded);
  const setHighlightedCitation = useC2Store((s) => s.setHighlightedCitation);

  const [shakeKey, setShakeKey] = useState<string | null>(null);
  const holdTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    };
  }, []);

  const highestActive =
    pendingTopThreat ??
    (() => {
      const active = tracks.find((tr) => tr.targetStatusObs !== 2);
      if (!active) return null;
      return {
        trackId: active.id,
        label: formatTrackLabel(active.id),
      };
    })();

  // Loading Skeleton (non-blocking)
  if (!ready) {
    return (
      <aside
        aria-label="Entity Inspector"
        data-testid="entity-inspector"
        className="gotham-glass fixed right-3 top-[52px] z-[30] w-[var(--chrome-inspector-width)] v51-inspector-frame p-3"
      >
        <div className="mb-2 flex items-center justify-between">
          <span className="bp6-skeleton h-4 w-32 rounded-[2px]" />
          <span className="bp6-skeleton h-4 w-16 rounded-[2px]" />
        </div>
        <div className="space-y-2">
          <div className="bp6-skeleton h-14 w-full rounded-[2px]" />
          <div className="bp6-skeleton h-20 w-full rounded-[2px]" />
          <div className="bp6-skeleton h-9 w-full rounded-[2px]" />
        </div>
        <div className="mt-2 text-[11px] text-[var(--text-secondary)]">
          {t("system.skeletonBoot", locale)}
        </div>
      </aside>
    );
  }

  // Collapsed 40px header or No Selection state
  if (selectedEntity === null || inspectorCollapsed) {
    return (
      <aside
        aria-label="Entity Inspector"
        data-testid="entity-inspector-collapsed"
        className="gotham-glass fixed right-3 top-[52px] z-[30] flex h-[40px] w-[var(--chrome-inspector-width)] v51-inspector-frame items-center justify-between px-3"
      >
        <div className="flex min-w-0 items-center gap-2 text-[12px] text-[var(--text-secondary)]">
          <span className="truncate">
            {selectedEntity === null
              ? highestActive
                ? `No selection · highest threat: ${highestActive.label}`
                : "No active hostile tracks"
              : selectedEntity.kind === "track"
                ? `${formatTrackLabel(selectedEntity.id)} (Collapsed)`
                : "Selection collapsed"}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {selectedEntity === null && highestActive && (
            <Button
              small
              minimal
              intent="primary"
              text="Select"
              onClick={() => {
                if (pendingTopThreat) acceptPendingTopThreat();
                else selectEntity({ kind: "track", id: highestActive.trackId }, "manual");
              }}
            />
          )}
          {selectedEntity !== null && (
            <Button
              small
              minimal
              icon="chevron-down"
              aria-label="Expand Entity Inspector"
              onClick={() => setInspectorCollapsed(false)}
            />
          )}
        </div>
      </aside>
    );
  }

  // Track selection view
  if (selectedEntity.kind === "track") {
    const track = tracks.find((tr) => tr.id === selectedEntity.id);
    if (!track) {
      return (
        <aside
          aria-label="Entity Inspector"
          data-testid="entity-inspector"
          className="gotham-glass fixed right-3 top-[52px] z-[30] w-[var(--chrome-inspector-width)] v51-inspector-frame p-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[var(--text-primary)]">
              No active hostile tracks
            </span>
            <Button
              small
              minimal
              icon="cross"
              aria-label={t("inspector.close", locale)}
              onClick={() => selectEntity(null, "manual")}
            />
          </div>
          <p className="mt-2 text-[12px] text-[var(--text-secondary)]">
            {logs[0]?.message ?? t("system.emptyTracks", locale)}
          </p>
        </aside>
      );
    }

    const affil = getAffiliationForTrack(track);
    const tewa = tewaByTrack[track.id];
    const assess = assessByTrack[track.id];
    const doctrine = doctrineByTrack[track.id];
    const trackMcts = mctsPlan.perTrack[track.id];
    const trackConf = conformal.perTrack[track.id];
    const countdown = trackCountdowns[track.id];
    const tCpa = countdown?.tCpaSeconds ?? tewa?.tCpaSeconds ?? null;
    const uncertaintyM = countdown?.uncertaintyRadiusM ?? track.uncertaintyRadiusM;
    const briefText =
      !edgeOnly && assess
        ? assess.tacticalRationale
        : track.opticalBirdHint
          ? `Avian biological track — ROE weapons hold active (${formatSpeedMps(tewa?.speedMps ?? 12)}).`
          : `Deterministic MCTS recommends ${tewa?.recommendedEffector ?? "TRACK_AND_MONITOR"} vs ${formatTrackLabel(track.id)} (CPA ${formatCountdownSec(tCpa)}).`;

    const isRuleBased = edgeOnly || !assess || assess.aiSource === "deterministic-fallback";
    const briefExpanded = Boolean(briefExpandedByTrack[track.id]);
    const citedEvidence = assess?.citedSensorEvidence ?? [
      `X-TAR3D SNR ${track.snrDb.toFixed(1)} dB`,
      track.rfDetected ? "ESM RF active" : "RF silent",
    ];
    const counterfactualFlip =
      assess?.counterfactualFlip ??
      "If NODE-01 ammo < 4 or fog > 70%: escalate to 30 kW HEL / CIWS";
    const briefTime = assess?.generatedAtIso
      ? formatIsoTimeUtc(assess.generatedAtIso)
      : formatIsoTimeUtc(new Date().toISOString());

    const isArmedForTrack = armedEffector && armedEffector.trackId === track.id;

    const triggerEffector = (eff: ArmableEffectorKey) => {
      const roe = evaluateEffectorRoe({
        track,
        effector: eff,
        nodes,
        forecast,
        selectedTrackId: track.id,
      });
      if (!roe.authorized && !reducedMotion) {
        setShakeKey(eff);
        window.setTimeout(() => setShakeKey(null), 320);
      }
      onArmOrConfirm(eff);
    };

    const roeCallout = track.opticalBirdHint
      ? { intent: "warning" as const, text: "◆ ROE LOCK: Biological avian signature — weapons hold." }
      : track.iffConfirmed
        ? { intent: "success" as const, text: "● CIVIL — 🔒 WEAPONS LOCKED (Mode-S IFF)." }
        : forecast.collateralHouseId >= 0 && tewa?.recommendedEffector === "HARD_KILL_35MM_CIWS"
          ? {
              intent: "warning" as const,
              text: `◆ ROE VETO: HOUSE-${String(forecast.collateralHouseId).padStart(2, "0")} inside CIWS backstop.`,
            }
          : {
              intent: "primary" as const,
              text: `ROE Status: Cleared for ${tewa?.recommendedEffector ?? "TRACK_AND_MONITOR"}`,
            };

    return (
      <aside
        aria-label="Entity Inspector"
        data-testid="entity-inspector"
        className="gotham-glass fixed right-3 top-[52px] z-[30] flex max-h-[calc(100vh-180px)] w-[var(--chrome-inspector-width)] min-w-0 v51-inspector-frame flex-col overflow-hidden"
      >
        {/* Sticky Header */}
        <div className="border-b border-[var(--surface-border)] bg-[var(--surface-rail)] px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <MilStdGlyph affiliation={affil} size={20} dotted={track.status === "COASTING"} />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[14px] font-bold text-[var(--text-primary)]">
                    {formatTrackLabel(track.id)}
                  </span>
                  <Tag
                    minimal
                    intent={
                      affil === "HOSTILE"
                        ? "danger"
                        : affil === "CIVIL" || affil === "NEUTRAL"
                          ? "success"
                          : "warning"
                    }
                    className="!text-[10px] !font-bold"
                  >
                    {affil}
                  </Tag>
                </div>
                <div className="truncate text-[11px] text-[var(--text-secondary)]">
                  {track.rfDetected ? "RF DETECTED" : "RF SILENT"} ·{" "}
                  {tewa ? nodes[tewa.primaryThreatenedNode]?.code : "Sector"}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              <Button
                small
                minimal
                active={inspectorPinned}
                icon="pin"
                aria-label={t("inspector.pin", locale)}
                onClick={toggleInspectorPin}
              />
              <Button
                small
                minimal
                icon="chevron-up"
                aria-label={t("inspector.collapse", locale)}
                onClick={() => setInspectorCollapsed(true)}
              />
              <Button
                small
                minimal
                icon="cross"
                aria-label={t("inspector.close", locale)}
                onClick={() => selectEntity(null, "manual")}
              />
            </div>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {selectionSource === "auto" && (
              <Tag minimal className="!text-[10px] !text-[var(--text-secondary)]">
                {t("inspector.autoSelected", locale)}
              </Tag>
            )}
            {isArmedForTrack && (
              <Tag
                intent="warning"
                data-testid="inspector-armed-badge"
                className="tabular-nums !text-[10px] !font-bold"
              >
                ARMED: {armedEffector.effector} ({(armedRemainingMs / 1000).toFixed(1)}s)
              </Tag>
            )}
          </div>
        </div>

        {/* Tabbed Body */}
        <div className="min-h-0 min-w-0 flex-1 break-words overflow-x-hidden overflow-y-auto px-3 py-2">
          <Tabs
            id="entity-inspector-tabs"
            selectedTabId={inspectorTab}
            onChange={(id) => setInspectorTab(id as typeof inspectorTab)}
            renderActiveTabPanelOnly
          >
            <Tab
              id="overview"
              title={t("inspector.tabOverview", locale)}
              panel={
                <div className="space-y-3 pt-1">
                  {inspectorError && (
                    <Callout intent="danger" title="Assessment Error">
                      <div className="flex items-center justify-between text-[12px]">
                        <span>{inspectorError}</span>
                        <Button small text="Retry" onClick={onRetryAiAssess} />
                      </div>
                    </Callout>
                  )}

                  {/* Breach Countdown (10 Hz) */}
                  <div className="flex items-baseline justify-between rounded-[2px] border border-[var(--surface-border)] bg-[var(--surface-rail)] px-2.5 py-2">
                    <div>
                      <div className="label-micro">Breach Countdown</div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        Target: {tewa ? nodes[tewa.primaryThreatenedNode]?.code : "—"}
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <span
                        className={`font-mono text-[20px] font-bold ${
                          tCpa !== null && tCpa < 10
                            ? "text-[var(--accent-hostile-text)]"
                            : "text-[var(--text-primary)]"
                        }`}
                      >
                        {tCpa === null ? "—" : `T−${formatCountdownSec(tCpa)}`}
                      </span>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        ±{formatDistanceM(uncertaintyM)}
                      </div>
                    </div>
                  </div>

                  {/* Bayesian Goal Posterior Bar Chart */}
                  <div>
                    <div className="label-micro mb-1">Bayesian Goal Posterior P(g|x)</div>
                    <div className="space-y-1">
                      {NODE_CODES.map((nid, idx) => {
                        const prob = trackMcts?.bayesianGoalProbs[idx] ?? (idx === 0 ? 0.5 : 0.1);
                        return (
                          <div key={nid} className="flex items-center gap-2 text-[11px]">
                            <span className="w-[56px] shrink-0 font-mono text-[var(--text-secondary)]">
                              {nodes[nid]?.code}
                            </span>
                            <div className="flex-1">
                              <ProgressBar
                                value={prob}
                                intent={prob > 0.5 ? "danger" : "primary"}
                                stripes={false}
                                animate={false}
                                className="!h-1.5"
                              />
                            </div>
                            <span className="w-[34px] text-right tabular-nums text-[var(--text-primary)]">
                              {Math.round(prob * 100)}%
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* MCTS Recommendation + Expected Outcome Delta */}
                  <div className="rounded-[2px] border border-[var(--surface-border)] bg-[var(--surface-rail)] px-2.5 py-2 text-[12px]">
                    <div className="flex items-center justify-between">
                      <span className="label-micro">MCTS Recommendation</span>
                      <span className="tabular-nums text-[11px] text-[var(--accent-civil-text)]">
                        Δ Survival +{Math.round(mctsPlan.survivalDeltaPct)}%
                      </span>
                    </div>
                    <div className="mt-1 font-semibold text-[var(--accent-predict-text)]">
                      {tewa?.recommendedEffector ?? "TRACK_AND_MONITOR"} · Pk{" "}
                      {Math.round((tewa?.predictedPk ?? 0) * 100)}%
                    </div>
                  </div>

                  {/* ROE Status Callout */}
                  <Callout intent={roeCallout.intent} className="!py-2 !text-[12px]">
                    {roeCallout.text}
                  </Callout>

                  {/* AI / RULE-BASED Brief (zero layout shift on fallback) */}
                  <Card
                    compact
                    className="!border !border-[var(--surface-border)] !bg-[var(--surface-rail)] !p-2.5"
                    data-testid="inspector-ai-brief"
                  >
                    <div className="mb-1 flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <Tag
                          minimal
                          intent={isRuleBased ? "none" : "primary"}
                          data-testid="ai-provenance-tag"
                          className="!text-[10px] !font-bold"
                        >
                          {isRuleBased ? t("inspector.ruleBasedTag", locale) : t("inspector.aiTag", locale)}
                        </Tag>
                        <span className="tabular-nums text-[10px] text-[var(--text-tertiary)]">
                          {briefTime}
                        </span>
                      </div>
                      <span className="tabular-nums text-[10px] text-[var(--text-secondary)]">
                        Cov {formatPercent(assess?.conformalCoverage ?? conformal.liveEmpiricalCoverage, 0)}
                      </span>
                    </div>

                    <p
                      className={`m-0 text-[12px] leading-snug text-[var(--text-primary)] ${
                        briefExpanded ? "" : "line-clamp-2"
                      }`}
                    >
                      {briefText}
                    </p>

                    <div className="mt-1.5 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => toggleBriefExpanded(track.id)}
                        className="cursor-pointer border-0 bg-transparent p-0 text-[11px] font-medium text-[var(--accent-predict-text)] underline"
                      >
                        {briefExpanded
                          ? t("inspector.collapseBrief", locale)
                          : t("inspector.expandBrief", locale)}
                      </button>
                      <span className="text-[10px] text-[var(--text-tertiary)]">
                        {isRuleBased ? "Deterministic" : assess?.aiSource}
                      </span>
                    </div>

                    {briefExpanded && (
                      <div className="mt-2 space-y-1.5 border-t border-[var(--surface-border)] pt-2 text-[11px]">
                        <div className="text-[var(--text-secondary)]">
                          <strong className="text-[var(--text-primary)]">
                            {t("inspector.counterfactualLabel", locale)}:
                          </strong>{" "}
                          {counterfactualFlip}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {citedEvidence.map((ev) => (
                            <button
                              key={ev}
                              type="button"
                              onMouseEnter={() => setHighlightedCitation(ev)}
                              onMouseLeave={() => setHighlightedCitation(null)}
                              onClick={() => {
                                setHighlightedCitation(ev);
                                setInspectorTab("evidence");
                              }}
                              className="cursor-pointer rounded-[2px] border border-[var(--surface-border-strong)] bg-[var(--surface-card)] px-1.5 py-0.5 text-[10px] text-[var(--accent-predict-text)] hover:border-[var(--border-active)]"
                            >
                              {ev}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </Card>
                </div>
              }
            />

            <Tab
              id="evidence"
              title={t("inspector.tabEvidence", locale)}
              panel={
                <div className="space-y-2 pt-1">
                  {evidenceRows.map((row) => {
                    const isHighlighted =
                      highlightedCitation !== null &&
                      (highlightedCitation.toUpperCase().includes(row.code) ||
                        highlightedCitation.toUpperCase().includes(row.modality));
                    const isMapLit = highlightedSensor?.id === row.sensorId;
                    return (
                      <div
                        key={row.sensorId}
                        data-testid={`evidence-row-${row.code}`}
                        className={`rounded-[2px] border px-2.5 py-2 text-[12px] ${
                          isHighlighted || isMapLit
                            ? "border-[var(--border-active)] bg-[#4C90F0]/15"
                            : "border-[var(--surface-border)] bg-[var(--surface-rail)]"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <Tag minimal className="font-mono !text-[10px] !font-bold">
                              [{row.code}]
                            </Tag>
                            <span className="font-medium text-[var(--text-primary)]">
                              {row.modality}
                            </span>
                            {row.degraded && (
                              <Tag minimal intent="warning" className="!text-[10px]">
                                ◆ DEGRADED
                              </Tag>
                            )}
                          </div>
                          <span className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                            {Math.round(row.confidence * 100)}% · wt{" "}
                            {Math.round(row.contributionWeight * 100)}%
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
                          {row.detail}
                        </div>
                        <div className="mt-1.5 flex items-center justify-between">
                          <span className="tabular-nums text-[10px] text-[var(--text-tertiary)]">
                            Updated T+{row.lastUpdateSec.toFixed(1)}s
                          </span>
                          <Button
                            small
                            minimal
                            active={isMapLit}
                            intent="primary"
                            text={t("inspector.showOnMap", locale)}
                            onClick={() =>
                              setHighlightedSensor(
                                isMapLit
                                  ? null
                                  : {
                                      id: row.sensorId,
                                      nodeId: row.nodeId,
                                      modality: row.modality,
                                    }
                              )
                            }
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              }
            />

            <Tab
              id="timeline"
              title={t("inspector.tabTimeline", locale)}
              panel={
                <div className="space-y-1.5 pt-1">
                  {objectEvents.length === 0 ? (
                    <div className="text-[12px] text-[var(--text-secondary)]">
                      No recorded events yet for {formatTrackLabel(track.id)}.
                    </div>
                  ) : (
                    objectEvents
                      .slice()
                      .reverse()
                      .map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => onJumpTimelineToSimSec(ev.simTimeSec)}
                          className="flex w-full cursor-pointer items-start justify-between gap-2 rounded-[2px] border border-[var(--surface-border)] bg-[var(--surface-rail)] px-2.5 py-1.5 text-left text-[11px] hover:border-[var(--border-active)]"
                        >
                          <div>
                            <div className="font-semibold text-[var(--text-primary)]">
                              {ev.severity === "caution" ? "◆ " : ev.severity === "critical" ? "▲ " : "● "}
                              {ev.kind}
                            </div>
                            <div className="text-[var(--text-secondary)]">{ev.label}</div>
                          </div>
                          <span className="shrink-0 tabular-nums text-[var(--text-tertiary)]">
                            T+{ev.simTimeSec.toFixed(1)}s
                          </span>
                        </button>
                      ))
                  )}
                </div>
              }
            />

            <Tab
              id="provenance"
              title={t("inspector.tabProvenance", locale)}
              panel={
                <div className="space-y-2.5 pt-1 text-[12px]">
                  <div className="rounded-[2px] border border-[var(--surface-border)] bg-[var(--surface-rail)] p-2.5">
                    <div className="label-micro mb-1">Models & Calibration</div>
                    <dl className="m-0 grid grid-cols-2 gap-1 text-[11px] tabular-nums">
                      <dt className="text-[var(--text-tertiary)]">Tracker:</dt>
                      <dd className="m-0 text-right text-[var(--text-primary)]">
                        9-State Singer EKF
                      </dd>
                      <dt className="text-[var(--text-tertiary)]">Classifier:</dt>
                      <dd className="m-0 text-right text-[var(--text-primary)]">
                        {doctrine?.runtime ?? "ONNX 12-feat"}
                      </dd>
                      <dt className="text-[var(--text-tertiary)]">Conformal Set:</dt>
                      <dd className="m-0 text-right text-[var(--text-primary)]">
                        ACI α={conformal.globalAlphaT.toFixed(2)} (
                        {formatPercent(trackConf?.empiricalCoverage ?? conformal.liveEmpiricalCoverage, 1)})
                      </dd>
                      <dt className="text-[var(--text-tertiary)]">Freshness:</dt>
                      <dd className="m-0 text-right text-[var(--text-primary)]">
                        T+{countdownSimSec.toFixed(1)}s
                      </dd>
                    </dl>
                  </div>

                  <div>
                    <div className="label-micro mb-1">Operator Audit Trail</div>
                    {auditTrail.filter((a) => a.trackId === track.id).length === 0 ? (
                      <div className="text-[11px] text-[var(--text-tertiary)]">
                        No operator commits recorded on {formatTrackLabel(track.id)}.
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {auditTrail
                          .filter((a) => a.trackId === track.id)
                          .slice(-6)
                          .reverse()
                          .map((a) => (
                            <div
                              key={a.id}
                              className="rounded-[2px] border border-[var(--surface-border)] bg-[var(--surface-rail)] px-2 py-1 text-[11px]"
                            >
                              <div className="flex justify-between font-semibold text-[var(--text-primary)]">
                                <span>
                                  {a.action} · {a.effector ?? "—"}
                                </span>
                                <span className="tabular-nums text-[var(--text-tertiary)]">
                                  {formatIsoTimeUtc(a.timestampIso)}
                                </span>
                              </div>
                              <div className="text-[var(--text-secondary)]">{a.reason}</div>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                </div>
              }
            />
          </Tabs>
        </div>

        {/* Sticky Arm-Then-Confirm Action Footer */}
        {!track.iffConfirmed && (
          <div className="border-t border-[var(--surface-border)] bg-[var(--surface-rail)] p-2.5">
            {roeVetoNotice && roeVetoNotice.trackId === track.id && (
              <div
                id="inspector-roe-veto-reason"
                role="status"
                className="mb-2 rounded-[2px] border border-[var(--accent-caution-stroke)] bg-[#EC9A3C]/15 px-2 py-1 text-[11px] text-[var(--accent-caution-text)]"
              >
                ◆ {roeVetoNotice.reason}
              </div>
            )}

            <div className="grid grid-cols-4 gap-1.5">
              {FOOTER_EFFECTORS.map((item) => {
                const roe = evaluateEffectorRoe({
                  track,
                  effector: item.effector,
                  nodes,
                  forecast,
                  selectedTrackId: track.id,
                });
                const isArmed =
                  isArmedForTrack && armedEffector.effector === item.effector;
                const vetoDescId = !roe.authorized
                  ? `veto-${item.key}`
                  : undefined;

                return (
                  <div key={item.effector} className="flex flex-col">
                    <Button
                      small
                      aria-label={
                        isArmed
                          ? `Confirm ${item.shortLabel} (${(armedRemainingMs / 1000).toFixed(1)}s)`
                          : `[${item.key}] ${item.shortLabel}`
                      }
                      aria-pressed={Boolean(isArmed)}
                      aria-describedby={vetoDescId}
                      data-testid={`effector-btn-${item.key}`}
                      intent={isArmed ? "warning" : roe.authorized ? "primary" : "none"}
                      onClick={() => triggerEffector(item.effector)}
                      onPointerDown={() => {
                        if (!isArmed) return;
                        holdTimerRef.current = window.setTimeout(() => {
                          onArmOrConfirm(item.effector);
                        }, 400);
                      }}
                      onPointerUp={() => {
                        if (holdTimerRef.current !== null) {
                          window.clearTimeout(holdTimerRef.current);
                          holdTimerRef.current = null;
                        }
                      }}
                      className={`!min-h-[40px] !w-full !px-1 !text-[11px] !font-semibold ${
                        isArmed
                          ? "!ring-2 !ring-[var(--border-active)]"
                          : !roe.authorized
                            ? "!opacity-70"
                            : ""
                      } ${shakeKey === item.effector ? "animate-bounce" : ""}`}
                    >
                      <span className="flex flex-col items-center leading-tight">
                        <span>
                          [{item.key}] {item.shortLabel}
                        </span>
                        <span className="tabular-nums text-[9px] text-[var(--text-secondary)]">
                          {isArmed
                            ? `${(armedRemainingMs / 1000).toFixed(1)}s`
                            : !roe.authorized
                              ? "VETO"
                              : formatInrCompact(ACTION_INR_COST[item.effector])}
                        </span>
                      </span>
                    </Button>
                    {!roe.authorized && (
                      <span id={vetoDescId} className="sr-only">
                        {roe.reason}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Tier-1 EW Jam accessible inline action */}
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <Button
                small
                fill
                aria-label="[5] EW Jam (Soft-Kill)"
                intent={
                  isArmedForTrack && armedEffector.effector === "SOFT_KILL_EW_JAM"
                    ? "warning"
                    : "none"
                }
                onClick={() => triggerEffector("SOFT_KILL_EW_JAM")}
                className="!min-h-[28px] !text-[11px]"
                text={
                  isArmedForTrack && armedEffector.effector === "SOFT_KILL_EW_JAM"
                    ? `Confirm [5] EW Jam (${(armedRemainingMs / 1000).toFixed(1)}s)`
                    : "[5] Soft-Kill EW Jam (NODE-03)"
                }
              />
            </div>
          </div>
        )}
      </aside>
    );
  }

  // Node Inspector View
  if (selectedEntity.kind === "node") {
    const node = nodes[selectedEntity.id];
    const assignedCount = tracks.filter(
      (tr) =>
        tr.targetStatusObs !== 2 &&
        tewaByTrack[tr.id]?.primaryThreatenedNode === selectedEntity.id
    ).length;

    return (
      <aside
        aria-label="Entity Inspector"
        data-testid="entity-inspector"
        className="gotham-glass fixed right-3 top-[52px] z-[30] w-[var(--chrome-inspector-width)] v51-inspector-frame p-3"
      >
        <div className="flex items-center justify-between border-b border-[var(--surface-border)] pb-2">
          <div className="flex items-center gap-2">
            <MilStdGlyph affiliation="FRIENDLY" size={20} />
            <div>
              <div className="font-mono text-[14px] font-bold text-[var(--text-primary)]">
                {node.code}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">{node.label}</div>
            </div>
          </div>
          <Button
            small
            minimal
            icon="cross"
            aria-label={t("inspector.close", locale)}
            onClick={() => selectEntity(null, "manual")}
          />
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-[12px] tabular-nums">
          <dt className="text-[var(--text-secondary)]">Health:</dt>
          <dd className="m-0 text-right font-semibold">
            {Math.round(node.hp)} / {node.maxHp} HP ({node.status})
          </dd>
          <dt className="text-[var(--text-secondary)]">Ammo / Channel:</dt>
          <dd className="m-0 text-right">{node.ammo}</dd>
          <dt className="text-[var(--text-secondary)]">Armor Rating:</dt>
          <dd className="m-0 text-right">{node.armorKpa} kPa</dd>
          <dt className="text-[var(--text-secondary)]">Inbound Tracks:</dt>
          <dd className="m-0 text-right">{assignedCount}</dd>
        </dl>
        <div className="mt-3">
          <Button
            small
            fill
            intent="primary"
            icon="locate"
            text="Focus Camera on Node"
            onClick={() => onFocusEntity(selectedEntity)}
          />
        </div>
      </aside>
    );
  }

  // Civilian House Inspector View
  if (selectedEntity.kind === "house") {
    const house = CIVILIAN_HOUSES.find((h) => h.id === selectedEntity.id);
    return (
      <aside
        aria-label="Entity Inspector"
        data-testid="entity-inspector"
        className="gotham-glass fixed right-3 top-[52px] z-[30] w-[var(--chrome-inspector-width)] v51-inspector-frame p-3"
      >
        <div className="flex items-center justify-between border-b border-[var(--surface-border)] pb-2">
          <div className="flex items-center gap-2">
            <MilStdGlyph affiliation="CIVIL" size={20} />
            <div>
              <div className="font-mono text-[14px] font-bold text-[var(--text-primary)]">
                HOUSE-{String(selectedEntity.id).padStart(2, "0")}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Civilian Collateral ROE Keep-Out
              </div>
            </div>
          </div>
          <Button
            small
            minimal
            icon="cross"
            aria-label={t("inspector.close", locale)}
            onClick={() => selectEntity(null, "manual")}
          />
        </div>
        <Callout intent="warning" className="mt-3 !text-[12px]">
          ◆ Vetoes [4] 35 mm AHEAD CIWS bursts whenever ballistic backstop ray intersects this structure.
        </Callout>
        {house && (
          <div className="mt-2 tabular-nums text-[12px] text-[var(--text-secondary)]">
            Grid offset: ({Math.round(house.x)}m, {Math.round(house.z)}m) · Footprint{" "}
            {house.width}×{house.depth}×{house.height} m
          </div>
        )}
      </aside>
    );
  }

  // Civil IFF Flight Inspector View (NO kinetic footer)
  if (selectedEntity.kind === "civilFlight") {
    return (
      <aside
        aria-label="Entity Inspector"
        data-testid="entity-inspector"
        className="gotham-glass fixed right-3 top-[52px] z-[30] w-[var(--chrome-inspector-width)] v51-inspector-frame p-3"
      >
        <div className="flex items-center justify-between border-b border-[var(--surface-border)] pb-2">
          <div className="flex items-center gap-2">
            <MilStdGlyph affiliation="CIVIL" size={20} />
            <div>
              <div className="font-mono text-[14px] font-bold text-[var(--text-primary)]">
                {selectedEntity.id}
              </div>
              <div className="text-[11px] text-[var(--accent-civil-text)]">
                Commercial ADS-B Corridor
              </div>
            </div>
          </div>
          <Button
            small
            minimal
            icon="cross"
            aria-label={t("inspector.close", locale)}
            onClick={() => selectEntity(null, "manual")}
          />
        </div>
        <Callout intent="success" className="mt-3 !text-[12px] !font-semibold">
          ● CIVIL — 🔒 WEAPONS LOCKED
        </Callout>
      </aside>
    );
  }

  // Sensor Inspector View
  if (selectedEntity.kind === "sensor") {
    const desc = SENSOR_CATALOG.find((s) => s.id === selectedEntity.id);
    const parentNode = nodes[selectedEntity.nodeId];
    return (
      <aside
        aria-label="Entity Inspector"
        data-testid="entity-inspector"
        className="gotham-glass fixed right-3 top-[52px] z-[30] w-[var(--chrome-inspector-width)] v51-inspector-frame p-3"
      >
        <div className="flex items-center justify-between border-b border-[var(--surface-border)] pb-2">
          <div>
            <div className="font-mono text-[14px] font-bold text-[var(--text-primary)]">
              [{desc?.code ?? "SNS"}] {desc?.label ?? selectedEntity.id}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Host: {parentNode?.code} · {parentNode?.status}
            </div>
          </div>
          <Button
            small
            minimal
            icon="cross"
            aria-label={t("inspector.close", locale)}
            onClick={() => selectEntity(null, "manual")}
          />
        </div>
        <div className="mt-3 tabular-nums text-[12px] text-[var(--text-secondary)]">
          Max Range: {formatNumberIn(desc?.maxRangeM ?? 5000)} m · FOV: {desc?.fovDeg ?? 360}°
        </div>
        <div className="mt-3">
          <Button
            small
            fill
            intent="primary"
            text="Highlight Sensor Cone on Map"
            onClick={() =>
              setHighlightedSensor({
                id: selectedEntity.id,
                nodeId: selectedEntity.nodeId,
                modality: selectedEntity.modality,
              })
            }
          />
        </div>
      </aside>
    );
  }

  // Multi-Select Summary (non-kinetic bulk actions only)
  return (
    <aside
      aria-label="Entity Inspector"
      data-testid="entity-inspector"
      className="gotham-glass fixed right-3 top-[52px] z-[30] w-[var(--chrome-inspector-width)] v51-inspector-frame p-3"
    >
      <div className="flex items-center justify-between border-b border-[var(--surface-border)] pb-2">
        <span className="text-[14px] font-semibold text-[var(--text-primary)]">
          {selectedEntity.items.length} Entities Selected
        </span>
        <Button
          small
          minimal
          icon="cross"
          aria-label={t("inspector.close", locale)}
          onClick={() => selectEntity(null, "manual")}
        />
      </div>
      <div className="mt-2 max-h-[200px] space-y-1 overflow-y-auto text-[12px]">
        {selectedEntity.items.map((it) => (
          <div
            key={`${it.kind}:${String(it.id)}`}
            className="flex items-center justify-between rounded-[2px] border border-[var(--surface-border)] bg-[var(--surface-rail)] px-2 py-1"
          >
            <span className="font-mono text-[var(--text-primary)]">
              {it.kind.toUpperCase()} · {String(it.id)}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        <Button
          small
          text="Focus"
          onClick={() => {
            const first = selectedEntity.items[0];
            if (first) onFocusEntity(first as SingleSelectedEntity);
          }}
        />
        <Button small text="Pin" onClick={toggleInspectorPin} />
        <Button small text="Export" onClick={onExportSelectedJson} />
      </div>
    </aside>
  );
}
