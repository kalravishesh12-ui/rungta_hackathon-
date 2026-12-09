"use client";

import { useRef } from "react";
import { Button, Tag } from "@blueprintjs/core";
import { useC2Store } from "@/store/c2Store";
import type { PipCorner } from "@/types/v51";
import { formatTrackLabel } from "@/utils/formatters";

const PIP_CORNERS: PipCorner[] = [
  "top-left",
  "top-right",
  "bottom-right",
  "bottom-left",
];

interface PipPodOverlayProps {
  onManualMinimizedChange?: () => void;
}

export function PipPodOverlay({ onManualMinimizedChange }: PipPodOverlayProps) {
  const pip = useC2Store((s) => s.pip);
  const setPipCorner = useC2Store((s) => s.setPipCorner);
  const togglePipExpanded = useC2Store((s) => s.togglePipExpanded);
  const setPipMinimized = useC2Store((s) => s.setPipMinimized);
  const setPipMode = useC2Store((s) => s.setPipMode);
  const opticalMode = useC2Store((s) => s.opticalMode);
  const selectedEntity = useC2Store((s) => s.selectedEntity);
  const tracks = useC2Store((s) => s.telemetry.tracks);
  const nodes = useC2Store((s) => s.telemetry.nodes);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  const selectedTrack =
    selectedEntity?.kind === "track"
      ? tracks.find((t) => t.id === selectedEntity.id && t.targetStatusObs !== 2)
      : tracks.find((t) => t.targetStatusObs !== 2);

  if (pip.mode === "OFF" || pip.minimized) {
    return (
      <div className="fixed bottom-[clamp(200px,22vh,260px)] left-1/2 z-[40] -translate-x-1/2">
        <Button
          small
          icon="eye-open"
          aria-label="Restore PiP Targeting Pod"
          data-testid="pip-restore-chip"
          onClick={() => {
            if (pip.mode === "OFF") setPipMode("DRONE_FPV");
            onManualMinimizedChange?.();
            setPipMinimized(false);
          }}
          className="gotham-glass !h-[40px] !border !border-[var(--border-active)] !px-3 !text-[12px]"
          text="PiP Pod [V]"
        />
      </div>
    );
  }

  const snapCornerFromPointer = (clientX: number, clientY: number) => {
    if (typeof window === "undefined") return;
    const isLeft = clientX < window.innerWidth / 2;
    const isTop = clientY < window.innerHeight / 2;
    const next: PipCorner = isTop
      ? isLeft
        ? "top-left"
        : "top-right"
      : isLeft
        ? "bottom-left"
        : "bottom-right";
    setPipCorner(next);
  };

  const posStyle: React.CSSProperties = {
    width: pip.expanded
      ? "min(480px, var(--chrome-pip-safe-width))"
      : "min(var(--chrome-pip-width), var(--chrome-pip-safe-width))",
    height: pip.expanded ? 270 : "var(--chrome-pip-height)",
    left:
      pip.corner === "bottom-left" || pip.corner === "top-left"
        ? "var(--chrome-pip-safe-left)"
        : undefined,
    right:
      pip.corner === "bottom-right" || pip.corner === "top-right"
        ? "var(--chrome-pip-safe-right)"
        : undefined,
    top: pip.corner === "top-left" || pip.corner === "top-right" ? 128 : undefined,
    bottom:
      pip.corner === "bottom-left" || pip.corner === "bottom-right"
        ? "clamp(200px, 22vh, 260px)"
        : undefined,
  };

  const moveToNextCorner = () => {
    const currentIndex = PIP_CORNERS.indexOf(pip.corner);
    setPipCorner(PIP_CORNERS[(currentIndex + 1) % PIP_CORNERS.length]);
  };

  const statusText = selectedTrack?.dazzled
    ? "OPTICAL DAZZLE BLIND"
    : selectedTrack?.jsDb !== undefined && selectedTrack.jsDb >= 0
      ? `EW J/S ${selectedTrack.jsDb.toFixed(0)}dB`
      : selectedTrack?.radarDetected
        ? `RWR LOCK ${selectedTrack.snrDb.toFixed(0)}dB`
        : "OPTICAL TRACK";

  return (
    <section
      aria-label="PiP Targeting Pod"
      data-testid="pip-targeting-pod"
      style={posStyle}
      className="pointer-events-auto fixed z-[40] flex flex-col justify-between overflow-hidden rounded-[2px] border border-[var(--border-active)] bg-transparent shadow-xl"
    >
      {/* Textual dazzle state overlay (non-visual fallback) */}
      {selectedTrack?.dazzled && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-white/75"
        />
      )}

      {/* Draggable Header */}
      <div
        role="toolbar"
        aria-label="PiP Pod Controls (Drag to snap corner)"
        onPointerDown={(e) => {
          dragStartRef.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={(e) => {
          if (!dragStartRef.current) return;
          const dist = Math.hypot(
            e.clientX - dragStartRef.current.x,
            e.clientY - dragStartRef.current.y
          );
          dragStartRef.current = null;
          if (dist > 24) snapCornerFromPointer(e.clientX, e.clientY);
        }}
        className="relative flex cursor-grab items-center justify-between border-b border-[var(--surface-border)] bg-[var(--surface-rail)] px-2 py-1 text-[11px]"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setPipMode(
                pip.mode === "DRONE_FPV" ? "ACTIVE_NODE_BORESIGHT" : "DRONE_FPV"
              )
            }
            className="cursor-pointer border-0 bg-transparent p-0 font-mono text-[11px] font-bold text-[var(--accent-predict-text)]"
          >
            {pip.mode === "DRONE_FPV"
              ? "FPV [V]"
              : `${nodes.EOIR_HEL_MSU.code} [N]`}
          </button>
          <Tag
            minimal
            intent={selectedTrack?.dazzled ? "warning" : "success"}
            title={statusText}
            className="!max-w-[96px] !truncate !text-[9px] !font-bold"
          >
            {statusText}
          </Tag>
        </div>

        <div className="flex items-center gap-0.5">
          <Button
            small
            minimal
            icon="locate"
            aria-label="Move PiP Pod to next safe corner"
            title="Move to next safe corner"
            onClick={moveToNextCorner}
            className="!min-h-[22px] !min-w-[22px] !p-0"
          />
          <Button
            small
            minimal
            icon={pip.expanded ? "minimize" : "maximize"}
            aria-label={pip.expanded ? "Shrink PiP Pod" : "Expand PiP Pod"}
            onClick={togglePipExpanded}
            className="!min-h-[22px] !min-w-[22px] !p-0"
          />
          <Button
            small
            minimal
            icon="cross"
            aria-label="Minimize PiP Pod to 40px chip"
            onClick={() => {
              onManualMinimizedChange?.();
              setPipMinimized(true);
            }}
            className="!min-h-[22px] !min-w-[22px] !p-0"
          />
        </div>
      </div>

      {/* Reticle Center */}
      <div className="pointer-events-none relative flex items-center justify-center">
        <div className="h-7 w-7 rounded-full border border-[#4C90F0]/75" />
      </div>

      {/* Footer */}
      <div className="relative flex items-center justify-between bg-[var(--surface-rail)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
        <span>
          {selectedTrack ? formatTrackLabel(selectedTrack.id) : "NO TARGET"}
        </span>
        <span>{opticalMode}</span>
      </div>
    </section>
  );
}
