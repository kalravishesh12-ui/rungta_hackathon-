"use client";

import { useEffect } from "react";
import { Button } from "@blueprintjs/core";
import { useC2Store } from "@/store/c2Store";
import { MilStdGlyph } from "@/components/MilStd2525d";
import { t } from "@/i18n/strings";

const LEGEND_STORAGE_KEY = "bharatShieldLegendSeen_v51";

export function MapLegend() {
  const locale = useC2Store((s) => s.locale);
  const activeDrawer = useC2Store((s) => s.activeDrawer);
  const legendExpanded = useC2Store((s) => s.legendExpanded);
  const setLegendExpanded = useC2Store((s) => s.setLegendExpanded);
  const dismissLegendOnce = useC2Store((s) => s.dismissLegendOnce);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const seen = window.localStorage.getItem(LEGEND_STORAGE_KEY);
      if (seen === "1") {
        dismissLegendOnce();
      } else {
        window.localStorage.setItem(LEGEND_STORAGE_KEY, "1");
      }
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, [dismissLegendOnce]);

  if (activeDrawer !== null) return null;

  if (!legendExpanded) {
    return (
      <div className="fixed bottom-3 left-[60px] z-[24]">
        <Button
          small
          icon="map-marker"
          text="Legend"
          aria-label="Expand Map Symbology Legend"
          data-testid="legend-toggle-btn"
          onClick={() => setLegendExpanded(true)}
          className="gotham-glass !min-h-[30px] !border !border-[var(--surface-border-strong)] !text-[12px]"
        />
      </div>
    );
  }

  return (
    <section
      aria-label={t("symbology.legendTitle", locale)}
      data-testid="map-legend-card"
      className="gotham-glass fixed bottom-3 left-[60px] z-[24] w-[240px] p-2.5 text-[11px]"
    >
      <div className="mb-2 flex items-center justify-between border-b border-[var(--surface-border)] pb-1">
        <span className="font-semibold text-[var(--text-primary)]">
          {t("symbology.legendTitle", locale)}
        </span>
        <Button
          small
          minimal
          icon="cross"
          aria-label="Collapse Legend"
          onClick={() => setLegendExpanded(false)}
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[var(--accent-hostile-text)]">
            <MilStdGlyph affiliation="HOSTILE" size={16} />
            <span>▲ HOSTILE</span>
          </span>
          <span className="text-[10px] text-[var(--text-tertiary)]">Solid diamond</span>
        </div>

        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[var(--accent-predict-text)]">
            <MilStdGlyph affiliation="FRIENDLY" size={16} />
            <span>■ FRIEND</span>
          </span>
          <span className="text-[10px] text-[var(--text-tertiary)]">Battery node</span>
        </div>

        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[var(--accent-civil-text)]">
            <MilStdGlyph affiliation="CIVIL" size={16} />
            <span>● CIVIL 🔒</span>
          </span>
          <span className="text-[10px] text-[var(--text-tertiary)]">Weapons locked</span>
        </div>

        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[var(--accent-unknown-text)]">
            <MilStdGlyph affiliation="UNKNOWN" size={16} />
            <span>■ UNK</span>
          </span>
          <span className="text-[10px] text-[var(--text-tertiary)]">Quatrefoil</span>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--surface-border)] pt-1.5">
          <span className="flex items-center gap-1.5 text-[var(--accent-predict-text)]">
            <span className="inline-block w-4 border-t-2 border-dashed border-[#4C90F0]" />
            <span>PRED</span>
          </span>
          <span className="text-[10px] text-[var(--text-tertiary)]">40% cloud / 5s pips</span>
        </div>

        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[var(--accent-caution-text)]">
            <span>◆</span>
            <span>ROE / SHADOW</span>
          </span>
          <span className="text-[10px] text-[var(--text-tertiary)]">Amber hatch</span>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between border-t border-[var(--surface-border)] pt-1.5 text-[10px] text-[var(--text-secondary)]">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-1.5 w-10 border-b border-l border-r border-[var(--text-primary)]" />
          <span className="tabular-nums">500 m</span>
        </span>
        <span className="font-mono font-bold">↑ N</span>
      </div>
    </section>
  );
}
