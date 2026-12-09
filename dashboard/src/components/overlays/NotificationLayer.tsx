"use client";

import { useEffect, useState } from "react";
import { Button, Callout, PopoverNext, SegmentedControl, Tag } from "@blueprintjs/core";
import { useC2Store } from "@/store/c2Store";
import type { NotificationTier } from "@/types/v51";
import { formatIsoTimeUtc } from "@/utils/formatters";

export interface NotificationLayerProps {
  onDownloadJson: (filename: string, content: string, mime: string) => void;
}

export function NotificationLayer({ onDownloadJson }: NotificationLayerProps) {
  const activeCriticalCallout = useC2Store((s) => s.activeCriticalCallout);
  const activeToasts = useC2Store((s) => s.activeToasts);
  const webglContextLost = useC2Store((s) => s.health.webglContextLost);
  const notificationHistory = useC2Store((s) => s.notificationHistory);
  const notificationCenterOpen = useC2Store((s) => s.notificationCenterOpen);
  const activeDrawer = useC2Store((s) => s.activeDrawer);
  const acknowledgeNotification = useC2Store((s) => s.acknowledgeNotification);
  const setNotificationCenterOpen = useC2Store((s) => s.setNotificationCenterOpen);
  const exportNotificationsJson = useC2Store((s) => s.exportNotificationsJson);
  const clearNotificationHistory = useC2Store((s) => s.clearNotificationHistory);
  const selectEntity = useC2Store((s) => s.selectEntity);

  const [tierFilter, setTierFilter] = useState<"all" | NotificationTier>("all");
  const [viewportWidth, setViewportWidth] = useState(0);

  useEffect(() => {
    const updateViewportWidth = () => setViewportWidth(window.innerWidth);
    updateViewportWidth();
    window.addEventListener("resize", updateViewportWidth);
    return () => window.removeEventListener("resize", updateViewportWidth);
  }, []);

  const filtered = notificationHistory.filter(
    (n) => tierFilter === "all" || n.tier === tierFilter
  );
  const toastTop = activeCriticalCallout ? 112 : 52;
  const centerTop =
    toastTop +
    Math.min(activeToasts.length, 4) * 64 +
    (webglContextLost ? 64 : 0);
  const overlayLeft =
    activeDrawer || viewportWidth < 1366 || viewportWidth === 0 ? 392 : 64;
  const inspectorWidth = viewportWidth <= 1919 ? 320 : 360;
  const overlayWidth = viewportWidth
    ? Math.max(0, viewportWidth - overlayLeft - inspectorWidth - 24)
    : 360;

  return (
    <>
      {/* Tier 1: Critical Assertive Banner */}
      <div
        role="region"
        aria-label="Critical Alerts"
        aria-live="assertive"
        className="pointer-events-none fixed left-[var(--chrome-overlay-left)] right-[var(--chrome-overlay-right)] top-[46px] z-[70] flex justify-center"
      >
        {activeCriticalCallout && (
          <Callout
            intent="danger"
            role="alert"
            data-testid="critical-alert-banner"
            className="pointer-events-auto gotham-glass !w-[min(560px,var(--chrome-overlay-width))] !max-w-none !border-[var(--accent-hostile-stroke)] !py-2 !shadow-xl"
          >
            <div className="flex min-w-0 items-start justify-between gap-2">
              <div className="min-w-0 flex-1 break-words text-[12px]">
                <strong className="text-[var(--accent-hostile-text)]">
                  ▲ {activeCriticalCallout.title}
                  {activeCriticalCallout.coalescedCount > 1
                    ? ` ×${activeCriticalCallout.coalescedCount}`
                    : ""}
                  :
                </strong>{" "}
                <span className="text-[var(--text-primary)]">
                  {activeCriticalCallout.message}
                </span>
              </div>
              <Button
                small
                className="shrink-0"
                intent="danger"
                text="Acknowledge"
                onClick={() => acknowledgeNotification(activeCriticalCallout.id)}
              />
            </div>
          </Callout>
        )}
      </div>

      {/* Tier 2 & 3: Polite Warning / Info Toasts */}
      <div
        role="status"
        aria-live="polite"
        style={{
          left: "var(--chrome-overlay-left)",
          right: "var(--chrome-overlay-right)",
          top: toastTop,
        }}
        className="pointer-events-none fixed z-[70] flex flex-col gap-1.5"
      >
        {activeToasts.slice(0, 4).map((toast) => (
          <div
            key={toast.id}
            data-testid={`toast-${toast.tier}`}
            className={`pointer-events-auto gotham-glass flex min-w-0 items-start justify-between gap-2 px-2.5 py-2 text-[11px] ${
              toast.tier === "warning"
                ? "!border-[var(--accent-caution-stroke)]"
                : "!border-[var(--border-active)]"
            }`}
          >
            <div className="min-w-0 flex-1 break-words">
              <div
                className={`font-semibold ${
                  toast.tier === "warning"
                    ? "text-[var(--accent-caution-text)]"
                    : "text-[var(--accent-predict-text)]"
                }`}
              >
                {toast.tier === "warning" ? "◆ " : "● "}
                {toast.title}
                {toast.coalescedCount > 1 ? ` ×${toast.coalescedCount}` : ""}
              </div>
              <div className="mt-0.5 text-[var(--text-secondary)]">{toast.message}</div>
            </div>
            <Button
              small
              minimal
              icon="cross"
              aria-label="Dismiss notification"
              onClick={() => acknowledgeNotification(toast.id)}
            />
          </div>
        ))}
      </div>

      {/* Notification Center Popover */}
      <PopoverNext
        isOpen={notificationCenterOpen}
        onClose={() => setNotificationCenterOpen(false)}
        interactionKind="click"
        placement="bottom-start"
        targetProps={{
          style: {
            position: "fixed",
            left: overlayLeft + 16,
            top: centerTop,
            width: 0,
            height: 0,
          },
        }}
        content={
          <div
            aria-label="Notification Center"
            data-testid="notification-center-popover"
            style={{
              width: Math.min(360, overlayWidth - 24),
              maxHeight: "calc(100vh - 120px)",
            }}
            className="overflow-hidden p-3 text-[12px] text-[var(--text-primary)]"
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="font-semibold">Notification Center</span>
              <div className="flex gap-1">
                <Button
                  small
                  minimal
                  icon="download"
                  text="Export"
                  onClick={() =>
                    onDownloadJson(
                      "bharat-shield-notifications.json",
                      exportNotificationsJson(),
                      "application/json"
                    )
                  }
                />
                <Button small minimal text="Clear" onClick={clearNotificationHistory} />
              </div>
            </div>

            <SegmentedControl
              fill
              small
              value={tierFilter}
              onValueChange={(v) => setTierFilter(v as "all" | NotificationTier)}
              options={[
                { label: "All", value: "all" },
                { label: "Critical", value: "critical" },
                { label: "Warning", value: "warning" },
                { label: "Info", value: "info" },
              ]}
            />

            <div className="mt-2 max-h-[min(260px,calc(100vh-190px))] space-y-1.5 overflow-y-auto">
              {filtered.length === 0 ? (
                <div className="py-4 text-center text-[11px] text-[var(--text-tertiary)]">
                  No notifications in this tier.
                </div>
              ) : (
                filtered.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-[2px] border border-[var(--surface-border)] bg-[var(--surface-rail)] px-2 py-1.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between">
                      <Tag
                        minimal
                        intent={
                          n.tier === "critical"
                            ? "danger"
                            : n.tier === "warning"
                              ? "warning"
                              : "primary"
                        }
                        className="!text-[10px]"
                      >
                        {n.tier.toUpperCase()}
                        {n.coalescedCount > 1 ? ` ×${n.coalescedCount}` : ""}
                      </Tag>
                      <span className="tabular-nums text-[10px] text-[var(--text-tertiary)]">
                        {formatIsoTimeUtc(n.timestampIso)}
                      </span>
                    </div>
                    <div className="mt-1 font-medium text-[var(--text-primary)]">{n.title}</div>
                    <div className="text-[var(--text-secondary)]">{n.message}</div>
                    {n.entityRef && (
                      <Button
                        small
                        minimal
                        intent="primary"
                        text="Inspect"
                        className="mt-1 !p-0 !text-[10px]"
                        onClick={() => {
                          selectEntity(n.entityRef!, "manual");
                          setNotificationCenterOpen(false);
                        }}
                      />
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        }
      >
        <span className="block h-0 w-0" aria-hidden="true" />
      </PopoverNext>
    </>
  );
}
