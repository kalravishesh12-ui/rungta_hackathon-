"use client";

import { useMemo, useRef, useState } from "react";
import { Button, HTMLTable, Tag } from "@blueprintjs/core";
import { useC2Store } from "@/store/c2Store";
import { getAffiliationForTrack, MilStdGlyph } from "@/components/MilStd2525d";
import { t } from "@/i18n/strings";
import { formatCountdownSec, formatTrackLabel } from "@/utils/formatters";

type SummarySortKey = "rank" | "eta";

export function TacticalSummaryTable() {
  const locale = useC2Store((s) => s.locale);
  const tracks = useC2Store((s) => s.telemetry.tracks);
  const tewaByTrack = useC2Store((s) => s.telemetry.tewaByTrack);
  const nodes = useC2Store((s) => s.telemetry.nodes);
  const selectedEntity = useC2Store((s) => s.selectedEntity);
  const selectEntity = useC2Store((s) => s.selectEntity);

  const [open, setOpen] = useState(false);
  const [sortBy, setSortBy] = useState<SummarySortKey>("rank");
  const tableRegionRef = useRef<HTMLDivElement | null>(null);

  const rows = useMemo(() => {
    const active = tracks.filter((tr) => tr.targetStatusObs !== 2);
    const list = active.map((tr) => {
      const tewa = tewaByTrack[tr.id];
      return {
        track: tr,
        affil: getAffiliationForTrack(tr),
        cascadeScore: tewa?.cascadeScore ?? 0,
        eta: tewa?.tCpaSeconds ?? null,
        targetNode: tewa ? nodes[tewa.primaryThreatenedNode]?.code : "—",
        roeState: tr.iffConfirmed
          ? "🔒 WEAPONS LOCKED"
          : tr.opticalBirdHint
            ? "◆ ROE HOLD (AVIAN)"
            : tr.confirmedHits < 3
              ? "◆ TENTATIVE"
              : "● CLEARED",
      };
    });
    list.sort((a, b) => {
      if (sortBy !== "eta") return b.cascadeScore - a.cascadeScore;
      if (a.eta === null) return b.eta === null ? 0 : 1;
      if (b.eta === null) return -1;
      return a.eta - b.eta;
    });
    return list;
  }, [tracks, tewaByTrack, nodes, sortBy]);

  return (
    <>
      {/* Hidden-until-focus Skip Link (WCAG 2.2 Accessible Map Alternative) */}
      <a
        href="#tactical-summary-region"
        data-testid="skip-to-track-list"
        onClick={(e) => {
          e.preventDefault();
          setOpen(true);
          window.setTimeout(() => tableRegionRef.current?.focus(), 20);
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-14 focus:top-12 focus:z-[80] focus:rounded-[2px] focus:border-2 focus:border-[var(--border-active)] focus:bg-[var(--surface-popover)] focus:px-3 focus:py-1.5 focus:text-[12px] focus:font-semibold focus:text-[var(--text-primary)]"
      >
        {t("system.skipToTrackList", locale)}
      </a>

      {open && (
        <section
          id="tactical-summary-region"
          ref={tableRegionRef}
          tabIndex={-1}
          aria-label="Tactical Summary Accessible Track List"
          data-testid="tactical-summary-table"
          className="gotham-glass fixed left-[var(--chrome-overlay-left)] top-[120px] z-[65] max-h-[calc(100vh-140px)] w-[min(540px,var(--chrome-overlay-width))] max-w-none overflow-auto p-3"
        >
          <div className="mb-2 flex items-center justify-between border-b border-[var(--surface-border)] pb-1.5">
            <h2 className="m-0 text-[13px] font-semibold text-[var(--text-primary)]">
              Tactical Summary (Accessible Track List)
            </h2>
            <div className="flex items-center gap-1.5">
              <Button
                small
                minimal
                text={sortBy === "rank" ? "Sort: Threat" : "Sort: ETA"}
                onClick={() => setSortBy((s) => (s === "rank" ? "eta" : "rank"))}
              />
              <Button
                small
                minimal
                icon="cross"
                aria-label="Close Tactical Summary"
                onClick={() => setOpen(false)}
              />
            </div>
          </div>

          <HTMLTable compact interactive striped className="w-full text-[12px]">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Track</th>
                <th>Symbology</th>
                <th>ETA</th>
                <th>ROE State</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => {
                const isSelected =
                  selectedEntity?.kind === "track" &&
                  selectedEntity.id === r.track.id;
                return (
                  <tr
                    key={r.track.id}
                    className={isSelected ? "!bg-[#4C90F0]/20" : ""}
                  >
                    <td className="tabular-nums">#{idx + 1}</td>
                    <td className="font-mono font-semibold">
                      {formatTrackLabel(r.track.id)}
                    </td>
                    <td>
                      <span className="flex items-center gap-1">
                        <MilStdGlyph affiliation={r.affil} size={14} />
                        <span>{r.affil}</span>
                      </span>
                    </td>
                    <td className="tabular-nums">
                      {r.eta === null
                        ? "—"
                        : `${formatCountdownSec(r.eta)} → ${r.targetNode}`}
                    </td>
                    <td>
                      <Tag minimal className="!text-[10px]">
                        {r.roeState}
                      </Tag>
                    </td>
                    <td>
                      <Button
                        small
                        intent={isSelected ? "primary" : "none"}
                        text={isSelected ? "Selected" : "Select"}
                        onClick={() => {
                          selectEntity(
                            r.track.iffConfirmed
                              ? {
                                  kind: "civilFlight",
                                  id: formatTrackLabel(r.track.id),
                                }
                              : { kind: "track", id: r.track.id },
                            "manual"
                          );
                          setOpen(false);
                        }}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </HTMLTable>
        </section>
      )}
    </>
  );
}
