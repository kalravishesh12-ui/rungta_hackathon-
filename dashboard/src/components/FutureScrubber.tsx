"use client";

import { useState, type FormEvent } from "react";
import { Button, InputGroup, Tag, Tooltip } from "@blueprintjs/core";
import { useC2Store } from "@/store/c2Store";
import { t } from "@/i18n/strings";
import { formatSimOffsetSec } from "@/utils/formatters";

export interface FutureScrubberProps {
  onSubmitWhatIf: (e: FormEvent) => void;
  onClearShadowWhatIf: () => void;
}

export function FutureScrubber({
  onSubmitWhatIf,
  onClearShadowWhatIf,
}: FutureScrubberProps) {
  const locale = useC2Store((s) => s.locale);
  const paused = useC2Store((s) => s.paused);
  const setPaused = useC2Store((s) => s.setPaused);
  const timelineOffsetSec = useC2Store((s) => s.timelineOffsetSec);
  const timelineMode = useC2Store((s) => s.timelineMode);
  const setTimelineOffsetSec = useC2Store((s) => s.setTimelineOffsetSec);
  const returnToLive = useC2Store((s) => s.returnToLive);
  const simTimeSec = useC2Store((s) => s.countdown.simTimeSec);
  const timelineEvents = useC2Store((s) => s.telemetry.timelineEvents);
  const pendingTopThreat = useC2Store((s) => s.pendingTopThreat);
  const acceptPendingTopThreat = useC2Store((s) => s.acceptPendingTopThreat);

  const whatIfQuery = useC2Store((s) => s.ai.whatIfQuery);
  const whatIfLoading = useC2Store((s) => s.ai.whatIfLoading);
  const whatIfMeta = useC2Store((s) => s.ai.whatIfMeta);
  const shadowWhatIf = useC2Store((s) => s.telemetry.shadowWhatIf);
  const mctsPlan = useC2Store((s) => s.telemetry.mctsPlan);
  const updateAiSlice = useC2Store((s) => s.updateAiSlice);

  const [voiceListening, setVoiceListening] = useState(false);

  const handleVoicePtt = () => {
    if (typeof window === "undefined") return;
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown })
        .webkitSpeechRecognition;

    if (!SpeechRec) {
      updateAiSlice({ whatIfQuery: "NODE-01 offline fog 85% prioritize houses" });
      return;
    }

    try {
      const rec = new SpeechRec() as {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult:
          | ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void)
          | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
      rec.lang = "en-US";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setVoiceListening(true);
      rec.onresult = (ev) => {
        const text = ev.results?.[0]?.[0]?.transcript;
        if (text) updateAiSlice({ whatIfQuery: text });
      };
      rec.onerror = () => setVoiceListening(false);
      rec.onend = () => setVoiceListening(false);
      rec.start();
    } catch {
      setVoiceListening(false);
    }
  };

  // Visible events within [-60, 0] relative to current simTimeSec
  const visibleTicks = timelineEvents
    .map((ev) => {
      const rel = ev.simTimeSec - simTimeSec;
      return { ev, rel };
    })
    .filter(({ rel }) => rel >= -60 && rel <= 15);

  const isOffNow = Math.abs(timelineOffsetSec) > 0.05;

  return (
    <div
      role="region"
      aria-label="Timeline and What-If Dock"
      data-testid="bottom-dock"
      className="scrim-edge-bottom pointer-events-none fixed bottom-3 left-[var(--chrome-dock-left)] right-[var(--chrome-dock-right)] z-[35] flex flex-col items-center gap-1.5 px-2"
    >
      {pendingTopThreat && (
        <div className="pointer-events-auto gotham-glass flex flex-wrap items-center gap-2 px-2.5 py-1 text-[11px]">
          <span className="min-w-0 flex-1 text-[var(--accent-caution-text)]">
            ◆ New top threat: {pendingTopThreat.label} ({pendingTopThreat.threatenedNodeCode})
          </span>
          <Button
            small
            minimal
            intent="primary"
            text={t("inspector.selectAction", locale)}
            onClick={() => acceptPendingTopThreat()}
          />
        </div>
      )}

      <div className="pointer-events-auto gotham-glass flex w-full max-w-[var(--chrome-dock-max-width)] flex-col gap-1.5 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* Left Cluster: Play/Pause + Readout + Bidirectional Slider */}
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Button
              small
              minimal
              icon={paused ? "play" : "pause"}
              aria-label={paused ? "Resume Simulation (Space)" : "Pause Simulation (Space)"}
              onClick={() => setPaused(!paused)}
              className="!min-h-[28px] !min-w-[28px]"
            />

            <span
              data-testid="timeline-readout"
              className="w-[54px] shrink-0 tabular-nums font-mono text-[12px] font-bold text-[var(--text-primary)] max-[1100px]:!hidden"
            >
              {formatSimOffsetSec(timelineOffsetSec)}
            </span>

            <div className="relative flex min-w-0 flex-1 items-center">
              {/* Future dashed blue region (0..+15s = 80%..100%) + widening uncertainty wedge */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-1 right-0 w-[20%] rounded-r-[2px] border border-dashed border-[#4C90F0]/60"
                style={{
                  background:
                    "linear-gradient(90deg, rgba(76,144,240,0.08) 0%, rgba(76,144,240,0.28) 100%)",
                }}
              />

              {/* NOW Marker at 80% (60 / 75) */}
              <div
                aria-hidden="true"
                title="NOW"
                className="pointer-events-none absolute bottom-0 top-0 left-[80%] z-10 w-[2px] bg-[var(--text-primary)]"
              >
                <span className="absolute -top-3 -translate-x-1/2 font-mono text-[9px] font-bold text-[var(--text-secondary)]">
                  NOW
                </span>
              </div>

              {/* Event Ticks */}
              {visibleTicks.map(({ ev, rel }) => {
                const leftPct = ((rel + 60) / 75) * 100;
                const isCusum = ev.kind === "CUSUM_CHANGE";
                const isRoe = ev.kind === "ROE_VETO";
                return (
                  <Tooltip
                    key={ev.id}
                    content={`${ev.kind}: ${ev.label} (${rel.toFixed(1)}s)`}
                  >
                    <span
                      style={{ left: `${leftPct}%` }}
                      className={`absolute top-0 z-10 -translate-x-1/2 cursor-help text-[9px] ${
                        isCusum || isRoe
                          ? "text-[var(--accent-caution-text)]"
                          : ev.severity === "critical"
                            ? "text-[var(--accent-hostile-text)]"
                            : "text-[var(--accent-predict-text)]"
                      }`}
                    >
                      {isCusum ? "◆" : isRoe ? "▒" : "•"}
                    </span>
                  </Tooltip>
                );
              })}

              <input
                type="range"
                min={-60}
                max={15}
                step={0.5}
                value={timelineOffsetSec}
                onChange={(e) => setTimelineOffsetSec(Number(e.target.value))}
                onKeyDown={(e) => {
                  const step = e.shiftKey ? 5 : 1;
                  if (e.key === "ArrowLeft") {
                    e.preventDefault();
                    setTimelineOffsetSec(timelineOffsetSec - step);
                  } else if (e.key === "ArrowRight") {
                    e.preventDefault();
                    setTimelineOffsetSec(timelineOffsetSec + step);
                  }
                }}
                aria-label="Bidirectional Timeline Scrubber (-60s to +15s)"
                data-testid="timeline-scrubber"
                className="relative z-20 h-5 w-full cursor-pointer accent-[#4C90F0]"
              />
            </div>

            <Tag
              minimal
              intent={
                timelineMode === "WHAT-IF"
                  ? "warning"
                  : timelineMode === "PREDICTED"
                    ? "primary"
                    : timelineMode === "HISTORICAL"
                      ? "none"
                      : "success"
              }
              data-testid="timeline-mode-tag"
              className="!text-[10px] !font-bold max-[1100px]:!hidden"
            >
              {timelineMode}
            </Tag>

            {isOffNow && (
              <Button
                small
                intent="primary"
                text={t("timeline.returnToLive", locale)}
                data-testid="return-to-live-btn"
                onClick={returnToLive}
                className="!text-[11px]"
              />
            )}
          </div>

          {/* Right Cluster: Voice PTT + Ask Gemini What-If */}
          <form onSubmit={onSubmitWhatIf} className="flex min-w-0 items-center gap-1.5">
            <Button
              small
              minimal
              icon="microphone"
              intent={voiceListening ? "danger" : "none"}
              aria-label="Voice Push to Talk for What-If Query"
              onClick={handleVoicePtt}
            />
            <InputGroup
              small
              value={whatIfQuery}
              onChange={(e) => updateAiSlice({ whatIfQuery: e.target.value })}
              placeholder="Ask Gemini What-If…"
              aria-label="Ask Gemini What-If Scenario Query"
              data-testid="whatif-input"
              className="!w-[190px] !text-[12px] max-[1100px]:!w-[120px]"
            />
            <Button
              small
              type="submit"
              intent="primary"
              loading={whatIfLoading}
              disabled={whatIfLoading || whatIfQuery.trim().length < 3}
              text="Run"
              data-testid="whatif-run-btn"
            />
            {(shadowWhatIf?.active || whatIfMeta) && (
              <Button
                small
                minimal
                icon="undo"
                aria-label="Undo Last What-If"
                onClick={onClearShadowWhatIf}
              />
            )}
          </form>
        </div>

        {(shadowWhatIf?.active || whatIfMeta) && (
          <div
            data-testid="whatif-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-dashed border-[var(--accent-caution-stroke)] bg-[#EC9A3C]/10 px-2 py-1 text-[11px]"
          >
            <span>
              <Tag minimal intent="warning" className="mr-1.5 !text-[10px] !font-bold">
                WHAT-IF
              </Tag>
              <strong className="text-[var(--text-primary)]">
                BASELINE {Math.round(shadowWhatIf?.doNothingSurvivalPct ?? mctsPlan.doNothingSurvivalPct)}% → OPT{" "}
                {Math.round(shadowWhatIf?.bestPlanSurvivalPct ?? mctsPlan.bestPlanSurvivalPct)}%
              </strong>{" "}
              <span className="text-[var(--text-secondary)]">
                — {whatIfMeta?.rationale}
              </span>
            </span>
            {whatIfMeta?.aiSource && (
              <Tag minimal className="!text-[10px]">
                {whatIfMeta.aiSource === "deterministic-fallback" ? "RULE-BASED" : "AI"}
              </Tag>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
