"use client";

import { useMemo } from "react";
import { MenuItem, Tag } from "@blueprintjs/core";
import { Omnibar } from "@blueprintjs/select";
import { useC2Store } from "@/store/c2Store";
import { CIVILIAN_HOUSES } from "@/engine/terrain";
import {
  SENSOR_CATALOG,
  type LayerVisibilityState,
  type SingleSelectedEntity,
} from "@/types/v51";
import { formatTrackLabel } from "@/utils/formatters";

export interface OmnibarActionItem {
  id: string;
  group: "Recent" | "Entities" | "Layers" | "Actions" | "Settings";
  title: string;
  subtitle: string;
  hotkey?: string;
  glyph: string;
  run: () => void;
}

export interface OmnibarModalProps {
  onFocusEntity: (entity: SingleSelectedEntity) => void;
  onOpenDataExport: () => void;
  onResetOverview: () => void;
}

const TypedOmnibar = Omnibar.ofType<OmnibarActionItem>();

export function OmnibarModal({
  onFocusEntity,
  onOpenDataExport,
  onResetOverview,
}: OmnibarModalProps) {
  const isOpen = useC2Store((s) => s.omnibarOpen);
  const setOmnibarOpen = useC2Store((s) => s.setOmnibarOpen);
  const recentIds = useC2Store((s) => s.recentOmnibarIds);
  const tracks = useC2Store((s) => s.telemetry.tracks);
  const nodes = useC2Store((s) => s.telemetry.nodes);
  const selectEntity = useC2Store((s) => s.selectEntity);
  const toggleLayer = useC2Store((s) => s.toggleLayer);
  const toggleDrawer = useC2Store((s) => s.toggleDrawer);
  const returnToLive = useC2Store((s) => s.returnToLive);
  const setEdgeOnly = useC2Store((s) => s.setEdgeOnly);
  const edgeOnly = useC2Store((s) => s.health.edgeOnly);
  const setTimeOfDay = useC2Store((s) => s.setTimeOfDay);
  const timeOfDay = useC2Store((s) => s.timeOfDay);

  const items = useMemo<OmnibarActionItem[]>(() => {
    const list: OmnibarActionItem[] = [];

    // Entities: Tracks & Civil Flights
    for (const trk of tracks) {
      if (trk.targetStatusObs === 2) continue;
      const entity: SingleSelectedEntity = trk.iffConfirmed
        ? { kind: "civilFlight", id: formatTrackLabel(trk.id) }
        : { kind: "track", id: trk.id };
      const key = `${entity.kind}:${String(entity.id)}`;
      const isRecent = recentIds.includes(key);
      list.push({
        id: key,
        group: isRecent ? "Recent" : "Entities",
        title: formatTrackLabel(trk.id),
        subtitle: trk.iffConfirmed
          ? "Civil IFF Flight · 🔒 WEAPONS LOCKED"
          : trk.opticalBirdHint
            ? "Neutral Biological · ROE Hold"
            : `Hostile Track · ${trk.status}`,
        glyph: trk.iffConfirmed ? "●" : trk.opticalBirdHint ? "●" : "▲",
        run: () => {
          selectEntity(entity, "manual");
          onFocusEntity(entity);
        },
      });
    }

    // Battery Nodes
    for (const n of Object.values(nodes)) {
      const entity: SingleSelectedEntity = { kind: "node", id: n.id };
      const key = `node:${n.id}`;
      list.push({
        id: key,
        group: recentIds.includes(key) ? "Recent" : "Entities",
        title: `${n.code} · ${n.label}`,
        subtitle: `${n.status} · ${Math.round(n.hp)}/${n.maxHp} HP`,
        glyph: "■",
        run: () => {
          selectEntity(entity, "manual");
          onFocusEntity(entity);
        },
      });
    }

    // Sensors
    for (const s of SENSOR_CATALOG) {
      const entity: SingleSelectedEntity = {
        kind: "sensor",
        id: s.id,
        nodeId: s.nodeId,
        modality: s.modality,
      };
      list.push({
        id: `sensor:${s.id}`,
        group: "Entities",
        title: `[${s.code}] ${s.label}`,
        subtitle: `Sensor · ${s.maxRangeM}m`,
        glyph: "◎",
        run: () => {
          selectEntity(entity, "manual");
        },
      });
    }

    // Civilian Houses
    for (const h of CIVILIAN_HOUSES) {
      const entity: SingleSelectedEntity = { kind: "house", id: h.id };
      list.push({
        id: `house:${h.id}`,
        group: "Entities",
        title: h.label,
        subtitle: "Civilian ROE Keep-Out Structure",
        glyph: "●",
        run: () => {
          selectEntity(entity, "manual");
          onFocusEntity(entity);
        },
      });
    }

    // Layer Toggles
    const layerMeta: Array<[keyof LayerVisibilityState, string]> = [
      ["viewshedShadow", "Toggle Viewshed Shadows (Amber)"],
      ["beliefClouds", "Toggle Particle Belief Clouds"],
      ["predictedPaths", "Toggle Ghost Futures"],
      ["historyTrails", "Toggle 30s Track History Trails"],
      ["groundTruthBda", "Toggle BDA Truth Overlay"],
    ];
    for (const [k, label] of layerMeta) {
      list.push({
        id: `layer:${k}`,
        group: "Layers",
        title: label,
        subtitle: "Map Layer Toggle",
        hotkey: k === "groundTruthBda" ? "T" : "L",
        glyph: "◫",
        run: () => toggleLayer(k),
      });
    }

    // Actions & Settings
    list.push(
      {
        id: "action:export-cot",
        group: "Actions",
        title: "Export CoT XML / Audit Report",
        subtitle: "Open Data drawer export preview",
        hotkey: "D",
        glyph: "⇪",
        run: onOpenDataExport,
      },
      {
        id: "action:return-live",
        group: "Actions",
        title: "Return Timeline to NOW (LIVE)",
        subtitle: "Snap playhead to 0.0s",
        hotkey: "T",
        glyph: "▶",
        run: returnToLive,
      },
      {
        id: "action:overview",
        group: "Actions",
        title: "Reset Camera to Overview",
        subtitle: "Fly camera back to tactical valley overview",
        hotkey: "Home",
        glyph: "⌂",
        run: onResetOverview,
      },
      {
        id: "setting:edge-only",
        group: "Settings",
        title: `Toggle EDGE-ONLY Mode (${edgeOnly ? "ON" : "OFF"})`,
        subtitle: "Switch between AI cloud and deterministic RULE-BASED mode",
        glyph: "◆",
        run: () => setEdgeOnly(!edgeOnly),
      },
      {
        id: "setting:scene-tod",
        group: "Settings",
        title: "Cycle Scene: Day / Dusk / Night",
        subtitle: "Change 3D optical environment lighting",
        glyph: "◐",
        run: () => setTimeOfDay(((timeOfDay + 1) % 3) as 0 | 1 | 2),
      },
      {
        id: "panel:analytics",
        group: "Actions",
        title: "Open Analytics Drawer",
        subtitle: "LinUCB sparkline, MCTS branches & micro-Doppler FFT",
        hotkey: "Y",
        glyph: "∿",
        run: () => toggleDrawer("analytics"),
      }
    );

    // Put Recent items at the top
    const groupOrder: Record<OmnibarActionItem["group"], number> = {
      Recent: 0,
      Entities: 1,
      Layers: 2,
      Actions: 3,
      Settings: 4,
    };
    list.sort((a, b) => groupOrder[a.group] - groupOrder[b.group]);
    return list;
  }, [
    tracks,
    nodes,
    recentIds,
    edgeOnly,
    timeOfDay,
    selectEntity,
    onFocusEntity,
    toggleLayer,
    onOpenDataExport,
    returnToLive,
    onResetOverview,
    setEdgeOnly,
    setTimeOfDay,
    toggleDrawer,
  ]);

  return (
    <TypedOmnibar
      isOpen={isOpen}
      items={items}
      onClose={() => setOmnibarOpen(false)}
      resetOnSelect
      inputProps={{
        placeholder: "Search tracks, nodes, houses, layers, or actions…",
        "aria-label": "Command Palette Search",
      }}
      itemPredicate={(query, item) => {
        const q = query.trim().toLowerCase();
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q) ||
          item.group.toLowerCase().includes(q)
        );
      }}
      itemRenderer={(item, { handleClick, modifiers }) => {
        if (!modifiers.matchesPredicate) return null;
        return (
          <MenuItem
            key={item.id}
            active={modifiers.active}
            onClick={handleClick}
            text={
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-4 text-center font-mono">{item.glyph}</span>
                  <div>
                    <div className="text-[13px] font-medium text-[var(--text-primary)]">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {item.subtitle}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Tag minimal className="!text-[10px]">
                    {item.group}
                  </Tag>
                  {item.hotkey && (
                    <kbd className="rounded-[2px] border border-[var(--surface-border)] px-1 font-mono text-[10px]">
                      {item.hotkey}
                    </kbd>
                  )}
                </div>
              </div>
            }
          />
        );
      }}
      onItemSelect={(item) => {
        item.run();
        setOmnibarOpen(false);
      }}
      overlayProps={{
        className: "bp6-dark",
        portalClassName: "v51-dialog-portal",
      }}
      noResults={<MenuItem disabled text="No matching entities, layers, or commands." />}
    />
  );
}
