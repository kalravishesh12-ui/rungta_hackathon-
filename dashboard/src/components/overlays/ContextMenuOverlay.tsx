"use client";

import { useEffect, useState } from "react";
import { Menu, MenuDivider, MenuItem } from "@blueprintjs/core";
import { useC2Store } from "@/store/c2Store";
import { localToWgs84 } from "@/engine/cotExporter";
import { distance3D } from "@/engine/tewaPolicy";
import type { SingleSelectedEntity, Vec3 } from "@/types/v51";
import { formatDistanceM, formatWgs84 } from "@/utils/formatters";

export interface ContextMenuOverlayProps {
  onFocusEntity: (entity: SingleSelectedEntity) => void;
  onSpawnFlankerAt: (pos: Vec3) => void;
}

export function ContextMenuOverlay({
  onFocusEntity,
  onSpawnFlankerAt,
}: ContextMenuOverlayProps) {
  const contextMenu = useC2Store((s) => s.contextMenu);
  const closeContextMenu = useC2Store((s) => s.closeContextMenu);
  const activeDrawer = useC2Store((s) => s.activeDrawer);
  const selectEntity = useC2Store((s) => s.selectEntity);
  const setInspectorTab = useC2Store((s) => s.setInspectorTab);
  const toggleInspectorPin = useC2Store((s) => s.toggleInspectorPin);
  const pushNotification = useC2Store((s) => s.pushNotification);
  const tracks = useC2Store((s) => s.telemetry.tracks);
  const nodes = useC2Store((s) => s.telemetry.nodes);

  const [measureAnchor, setMeasureAnchor] = useState<Vec3 | null>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const updateViewport = () =>
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    updateViewport();
    window.addEventListener("resize", updateViewport);
    return () => window.removeEventListener("resize", updateViewport);
  }, []);

  if (!contextMenu.open) return null;

  const targetEntity = contextMenu.entity;
  const worldPos = contextMenu.worldPos;
  const viewportWidth = viewport.width || 1920;
  const viewportHeight = viewport.height || 1080;
  const overlayLeft =
    activeDrawer || viewportWidth < 1366 ? 392 : 64;
  const inspectorWidth = viewportWidth <= 1919 ? 320 : 360;
  const overlayRight = Math.max(
    overlayLeft + 200,
    viewportWidth - inspectorWidth - 24
  );
  const safeWidth = overlayRight - overlayLeft;
  const menuWidth = Math.min(240, safeWidth);
  const menuHeight = Math.min(360, viewportHeight - 24);

  const getEntityWorldPos = (): Vec3 | null => {
    if (worldPos) return worldPos;
    if (!targetEntity) return null;
    if (targetEntity.kind === "track") {
      return tracks.find((t) => t.id === targetEntity.id)?.pos ?? null;
    }
    if (targetEntity.kind === "node") {
      return nodes[targetEntity.id]?.pos ?? null;
    }
    return null;
  };

  const posForCopy = getEntityWorldPos();

  const handleCopyCoords = async () => {
    if (!posForCopy) return;
    const wgs = localToWgs84(posForCopy);
    const text = formatWgs84(wgs.lat, wgs.lon, wgs.hae);
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      // Ignore clipboard failures in headless context
    }
    pushNotification({
      tier: "info",
      title: "Coordinates Copied",
      message: text,
      sourceKey: "copy-coords",
    });
    closeContextMenu();
  };

  const handleMeasure = () => {
    if (!posForCopy) {
      closeContextMenu();
      return;
    }
    if (!measureAnchor) {
      setMeasureAnchor(posForCopy);
      pushNotification({
        tier: "info",
        title: "Measure Anchor Set",
        message: "Right-click a second point and choose 'Measure from here' to read range.",
        sourceKey: "measure-anchor",
      });
    } else {
      const dist = distance3D(measureAnchor, posForCopy);
      pushNotification({
        tier: "info",
        title: "Slant Range Measurement",
        message: `Distance from anchor: ${formatDistanceM(dist)}`,
        sourceKey: "measure-result",
      });
      setMeasureAnchor(null);
    }
    closeContextMenu();
  };

  return (
    <div
      className="fixed inset-0 z-[60]"
      onClick={closeContextMenu}
      onContextMenu={(e) => {
        e.preventDefault();
        closeContextMenu();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          left: Math.max(
            overlayLeft,
            Math.min(contextMenu.screenX, overlayRight - menuWidth)
          ),
          top: Math.max(12, Math.min(contextMenu.screenY, viewportHeight - menuHeight - 12)),
          width: menuWidth,
          maxWidth: "calc(100vw - 24px)",
          maxHeight: "calc(100vh - 24px)",
        }}
        className="gotham-glass fixed min-w-[200px] overflow-y-auto border border-[var(--surface-border-strong)] bg-[var(--surface-popover)] shadow-xl"
      >
        <Menu className="!bg-transparent !p-1">
          {targetEntity && (
            <>
              <MenuItem
                icon="hand-up"
                text="Select"
                onClick={() => {
                  selectEntity(targetEntity, "manual");
                  closeContextMenu();
                }}
              />
              <MenuItem
                icon="locate"
                text="Focus camera"
                onClick={() => {
                  selectEntity(targetEntity, "manual");
                  onFocusEntity(targetEntity);
                  closeContextMenu();
                }}
              />
              {targetEntity.kind === "track" && (
                <MenuItem
                  icon="lab-test"
                  text="Show evidence"
                  onClick={() => {
                    selectEntity(targetEntity, "manual");
                    setInspectorTab("evidence");
                    closeContextMenu();
                  }}
                />
              )}
              <MenuItem
                icon="pin"
                text="Pin inspector"
                onClick={() => {
                  selectEntity(targetEntity, "manual");
                  toggleInspectorPin();
                  closeContextMenu();
                }}
              />
              <MenuDivider />
            </>
          )}

          <MenuItem
            icon="clipboard"
            text="Copy coordinates"
            disabled={!posForCopy}
            onClick={() => void handleCopyCoords()}
          />
          <MenuItem
            icon="arrows-horizontal"
            text={measureAnchor ? "Measure to here" : "Measure from here"}
            disabled={!posForCopy}
            onClick={handleMeasure}
          />

          {!targetEntity && activeDrawer === "redteam" && worldPos && (
            <>
              <MenuDivider />
              <MenuItem
                intent="warning"
                icon="warning-sign"
                text="Spawn flanker here"
                onClick={() => {
                  onSpawnFlankerAt(worldPos);
                  closeContextMenu();
                }}
              />
            </>
          )}
        </Menu>
      </div>
    </div>
  );
}
