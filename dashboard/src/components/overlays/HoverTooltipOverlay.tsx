"use client";

import { useC2Store } from "@/store/c2Store";

export function HoverTooltipOverlay() {
  const hover = useC2Store((s) => s.hoverEntity);
  if (!hover) return null;

  return (
    <div
      aria-hidden="true"
      data-testid="map-hover-tooltip"
      style={{
        left: hover.screenX + 14,
        top: hover.screenY + 14,
      }}
      className="pointer-events-none fixed z-[60] rounded-[2px] border border-[var(--surface-border-strong)] bg-[var(--surface-popover)] px-2 py-1 text-[11px] shadow-lg"
    >
      <div className="font-mono font-bold text-[var(--text-primary)]">
        {hover.label}
      </div>
      {hover.sublabel && (
        <div className="text-[10px] text-[var(--text-secondary)]">
          {hover.sublabel}
        </div>
      )}
    </div>
  );
}
