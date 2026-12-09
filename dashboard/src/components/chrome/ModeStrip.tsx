"use client";

import { useC2Store } from "@/store/c2Store";
import { t } from "@/i18n/strings";

export function ModeStrip() {
  const locale = useC2Store((s) => s.locale);

  return (
    <div
      aria-hidden="true"
      data-testid="mode-strip"
      title={t("chrome.modeStrip", locale)}
      className="fixed inset-x-0 top-0 z-[50] h-[4px] w-full"
      style={{
        background:
          "repeating-linear-gradient(90deg, rgba(236, 154, 60, 0.92) 0px, rgba(236, 154, 60, 0.92) 28px, rgba(47, 52, 60, 0.95) 28px, rgba(47, 52, 60, 0.95) 42px)",
      }}
    />
  );
}
