"use client";

import { useEffect, useRef } from "react";
import { Button, Tag } from "@blueprintjs/core";
import { useC2Store } from "@/store/c2Store";
import { formatInrCompact, formatTrackLabel } from "@/utils/formatters";

export interface AnalyticsDrawerProps {
  activeMctsPreviewBranch: number | null;
  onSelectMctsBranch: (branchIdx: number | null) => void;
}

function CostPerKillSparkline({ values }: { values: number[] }) {
  if (values.length === 0) {
    return (
      <div className="flex h-10 items-center justify-center rounded-[2px] border border-[var(--surface-border)] bg-[var(--bg-canvas)] text-[11px] text-[var(--text-tertiary)]">
        Awaiting first intercept cost-per-kill sample
      </div>
    );
  }
  const w = 268;
  const h = 40;
  const maxVal = Math.max(1, ...values);
  const pts = values.map((v, i) => {
    const x = values.length === 1 ? w / 2 : (i / (values.length - 1)) * (w - 10) + 5;
    const y = h - 5 - (Math.log10(v + 1) / Math.log10(maxVal + 1)) * (h - 10);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="h-10 w-full rounded-[2px] border border-[var(--surface-border)] bg-[var(--bg-canvas)]"
      role="img"
      aria-label="LinUCB cost per kill sparkline"
    >
      <polyline fill="none" stroke="#32A467" strokeWidth="1.8" points={pts.join(" ")} />
      {values.map((v, i) => {
        const [px, py] = pts[i].split(",");
        return (
          <circle
            key={`${i}-${v}`}
            cx={px}
            cy={py}
            r="2.4"
            fill={v >= 5000 ? "#E76A6E" : "#4C90F0"}
          />
        );
      })}
    </svg>
  );
}

export function AnalyticsDrawer({
  activeMctsPreviewBranch,
  onSelectMctsBranch,
}: AnalyticsDrawerProps) {
  const rlStats = useC2Store((s) => s.telemetry.rlStats);
  const mctsPlan = useC2Store((s) => s.telemetry.mctsPlan);
  const tracks = useC2Store((s) => s.telemetry.tracks);
  const selectedEntity = useC2Store((s) => s.selectedEntity);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const selTrack =
    selectedEntity?.kind === "track"
      ? tracks.find((t) => t.id === selectedEntity.id) ?? tracks[0] ?? null
      : tracks[0] ?? null;

  const selSpeed = selTrack
    ? Math.hypot(selTrack.vel.x, selTrack.vel.y, selTrack.vel.z)
    : 32;
  const selAcoustic = selTrack?.acousticHz ?? 142;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = "#111418";
    ctx.fillRect(0, 0, w, h);

    // Draw 32 Doppler FFT frequency bins
    const bins = 32;
    const binW = w / bins;
    const bodyCenter = Math.min(bins - 4, Math.max(4, Math.round((selSpeed / 70) * bins)));
    const bladeHarmonic = Math.min(bins - 2, Math.max(2, Math.round((selAcoustic / 250) * bins)));

    for (let i = 0; i < bins; i++) {
      const dBody = Math.exp(-Math.pow((i - bodyCenter) / 1.8, 2));
      const dBlade = 0.65 * Math.exp(-Math.pow((i - bladeHarmonic) / 2.6, 2));
      const dSideband = 0.35 * Math.exp(-Math.pow((i - (bodyCenter + 5)) / 1.4, 2));
      const mag = Math.min(1, dBody + dBlade + dSideband);
      const barH = Math.max(2, mag * (h - 14));

      ctx.fillStyle = mag > 0.7 ? "#4C90F0" : mag > 0.4 ? "#32A467" : "#475569";
      ctx.fillRect(i * binW + 1, h - barH - 4, binW - 2, barH);
    }

    ctx.fillStyle = "#ABB3BF";
    ctx.font = "10px monospace";
    ctx.fillText(
      `v=${selSpeed.toFixed(1)}m/s · rotor=${Math.round(selAcoustic)}Hz`,
      6,
      12
    );
  }, [selSpeed, selAcoustic]);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="label-micro">LinUCB Cost-Per-Kill</span>
          <Tag minimal intent="primary" className="tabular-nums !text-[10px]">
            CER {rlStats.costExchangeRatio.toFixed(1)}×
          </Tag>
        </div>
        <CostPerKillSparkline values={rlStats.costPerKillSparkline} />
        <div className="mt-1.5 flex justify-between tabular-nums text-[11px] text-[var(--text-secondary)]">
          <span>Spend {formatInrCompact(rlStats.totalDefenseSpendInr)}</span>
          <span>Kills {rlStats.killsRecorded}</span>
          <span>Saved {formatInrCompact(rlStats.destroyedThreatValueInr)}</span>
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="label-micro">Top-3 MCTS Branches (15s)</span>
          <span className="text-[10px] text-[var(--text-tertiary)]">
            Click to preview ghost
          </span>
        </div>
        <div className="space-y-1.5">
          {mctsPlan.topBranches.length === 0 ? (
            <div className="rounded-[2px] border border-[var(--surface-border)] bg-[var(--bg-canvas)] px-2.5 py-2 text-[11px] text-[var(--text-tertiary)]">
              Running 1,500 MCTS counterfactual rollouts…
            </div>
          ) : (
            mctsPlan.topBranches.slice(0, 3).map((b, idx) => {
              const isPreview = activeMctsPreviewBranch === idx;
              return (
                <Button
                  key={`${b.action}-${idx}`}
                  small
                  fill
                  active={isPreview}
                  intent={isPreview ? "primary" : "none"}
                  onClick={() => onSelectMctsBranch(isPreview ? null : idx)}
                  className="!justify-between !text-[11px]"
                >
                  <span className="truncate font-semibold">
                    #{idx + 1} {b.action} ({formatTrackLabel(b.recommendedTargetId)})
                  </span>
                  <span className="tabular-nums text-[var(--accent-predict-text)]">
                    J={b.expectedReward.toFixed(1)}
                  </span>
                </Button>
              );
            })
          )}
        </div>
      </div>

      <div>
        <div className="label-micro mb-1.5">Micro-Doppler FFT Spectrogram</div>
        <canvas
          ref={canvasRef}
          width={290}
          height={90}
          aria-label="Live micro-Doppler FFT spectrogram"
          className="w-full rounded-[2px] border border-[var(--surface-border)]"
        />
      </div>
    </div>
  );
}
