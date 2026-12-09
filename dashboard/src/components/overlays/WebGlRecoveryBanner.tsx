"use client";

import { Callout } from "@blueprintjs/core";
import { useC2Store } from "@/store/c2Store";

export function WebGlRecoveryBanner() {
  const lost = useC2Store((s) => s.health.webglContextLost);
  const critical = useC2Store((s) => s.activeCriticalCallout);
  const toasts = useC2Store((s) => s.activeToasts);
  if (!lost) return null;

  const top = 58 + (critical ? 68 : 0) + Math.min(toasts.length, 4) * 64;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="webgl-recovery-banner"
      style={{
        left: "var(--chrome-overlay-left)",
        right: "var(--chrome-overlay-right)",
        top,
      }}
      className="fixed z-[75] flex justify-center"
    >
      <Callout
        intent="warning"
        className="gotham-glass !w-[min(460px,var(--chrome-overlay-width))] !max-w-none !py-2"
      >
        ◆ Rendering paused — recovering WebGL2 tactical context… UI controls remain active.
      </Callout>
    </div>
  );
}
