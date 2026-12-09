"use client";

import { useState } from "react";
import { Button, Dialog, Tooltip } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/icons";
import { useC2Store } from "@/store/c2Store";
import { t } from "@/i18n/strings";
import type { ToolDrawerId } from "@/types/v51";

interface RailToolSpec {
  id: ToolDrawerId;
  icon: IconName;
  labelKey:
    | "rail.layers"
    | "rail.assets"
    | "rail.data"
    | "rail.analytics"
    | "rail.redteam";
  summary: string;
  details: string;
}

const RAIL_TOOLS: readonly RailToolSpec[] = [
  {
    id: "layers",
    icon: "layers",
    labelKey: "rail.layers",
    summary: "Toggle map layers, viewshed shadows, opacity, optical shader & camera POV.",
    details:
      "Controls visibility and opacity of the Three.js radar viewshed shadows (amber hatched), 2,048-SIR particle belief clouds, counterfactual ghost futures, MIL-STD-2525D decluttering, and world optical shaders (TACTICAL / FLIR / NVG).",
  },
  {
    id: "assets",
    icon: "locate",
    labelKey: "rail.assets",
    summary: "Inspect the 6 distributed battery nodes, HP, ammo, sensors & focus camera.",
    details:
      "Displays live health, ammunition reserves, sensor states, and datalink health for NODE-01 through NODE-06. Clicking any row selects the node in the Entity Inspector and flies the 3D camera to it.",
  },
  {
    id: "data",
    icon: "cloud-upload",
    labelKey: "rail.data",
    summary: "Monitor feed freshness, ingest DroneRF CSV/JSON & export CoT/JSON with audit.",
    details:
      "Shows live freshness and staleness across Open-Meteo, AvioADSB, DroneRF, and AI routes, validates uploaded sensor logs via Zod, and previews CoT v2.0 XML or C2 JSON reports (including operator audit trail) prior to download.",
  },
  {
    id: "analytics",
    icon: "timeline-line-chart",
    labelKey: "rail.analytics",
    summary: "LinUCB cost-per-kill sparkline, Top-3 MCTS branches & micro-Doppler FFT.",
    details:
      "Visualizes online LinUCB effector cost-exchange, lets you hover or click the Top-3 MCTS 15s rollout branches to preview their ghost trajectories in 3D, and renders a live micro-Doppler blade-flash FFT spectrogram.",
  },
  {
    id: "redteam",
    icon: "warning-sign",
    labelKey: "rail.redteam",
    summary: "Scenario selector & confirmed Red-Team adversarial mutations.",
    details:
      "Switch tactical raid scenarios (SEAD, Blinded Radar, Dark Swarm, Saturation Wave) or inject adversarial node sabotage, sensor degradation, and flanker spawns—each protected by a confirmation dialog.",
  },
];

export interface ToolRailProps {
  renderDrawerContent: (drawerId: ToolDrawerId) => React.ReactNode;
}

export function ToolRail({ renderDrawerContent }: ToolRailProps) {
  const locale = useC2Store((s) => s.locale);
  const activeDrawer = useC2Store((s) => s.activeDrawer);
  const toggleDrawer = useC2Store((s) => s.toggleDrawer);
  const [helpOpen, setHelpOpen] = useState(false);

  const activeSpec = RAIL_TOOLS.find((item) => item.id === activeDrawer) ?? null;

  return (
    <>
      <nav
        aria-label="Tactical Tools"
        data-testid="left-icon-rail"
        className="scrim-edge-left fixed bottom-0 left-0 top-[40px] z-[20] flex w-[48px] flex-col items-center gap-2 border-r border-[var(--surface-border)] bg-[var(--surface-rail)] py-2 backdrop-blur-md"
      >
        {RAIL_TOOLS.map((tool) => {
          const isActive = activeDrawer === tool.id;
          const label = t(tool.labelKey, locale);
          return (
            <Tooltip
              key={tool.id}
              content={label}
              placement="right"
              disabled={Boolean(activeDrawer)}
            >
              <div className="relative flex w-full justify-center">
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-1 left-0 w-[2px] bg-[var(--border-active)]"
                  />
                )}
                <Button
                  minimal={!isActive}
                  active={isActive}
                  icon={tool.icon}
                  aria-label={label}
                  aria-pressed={isActive}
                  data-testid={`rail-btn-${tool.id}`}
                  onClick={() => toggleDrawer(tool.id)}
                  className={`!h-[40px] !w-[40px] !min-h-[40px] !min-w-[40px] !p-0 ${
                    isActive
                      ? "!bg-[var(--surface-hover)] !text-[var(--text-primary)]"
                      : "!text-[var(--text-secondary)] hover:!bg-[var(--surface-hover)]"
                  }`}
                />
              </div>
            </Tooltip>
          );
        })}
      </nav>

      {activeDrawer && activeSpec && (
        <aside
          aria-label={`${t(activeSpec.labelKey, locale)} Drawer`}
          data-testid={`tool-drawer-${activeDrawer}`}
          className="gotham-glass fixed bottom-3 left-[60px] top-[52px] z-[25] flex w-[320px] flex-col overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-[var(--surface-border)] px-3 py-2">
            <h2 className="text-[13px] font-semibold tracking-wide text-[var(--text-primary)]">
              {t(activeSpec.labelKey, locale)}
            </h2>
            <Button
              small
              minimal
              icon="cross"
              aria-label="Close tool drawer (Esc)"
              onClick={() => toggleDrawer(activeDrawer)}
            />
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {renderDrawerContent(activeDrawer)}
          </div>

          <div className="border-t border-[var(--surface-border)] bg-[var(--surface-rail)] px-3 py-2 text-[11px] text-[var(--text-tertiary)]">
            <p className="m-0 leading-snug">{activeSpec.summary}</p>
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="mt-1 cursor-pointer border-0 bg-transparent p-0 text-[11px] font-medium text-[var(--accent-predict-text)] underline"
            >
              {t("rail.whatDoesThisShow", locale)}
            </button>
          </div>
        </aside>
      )}

      {activeSpec && (
        <Dialog
          isOpen={helpOpen}
          onClose={() => setHelpOpen(false)}
          title={`${t(activeSpec.labelKey, locale)} — Guide`}
          portalClassName="v51-dialog-portal"
          className="bp6-dark !bg-[var(--surface-popover)] !text-[var(--text-primary)]"
        >
          <div className="p-4 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            {activeSpec.details}
          </div>
        </Dialog>
      )}
    </>
  );
}
