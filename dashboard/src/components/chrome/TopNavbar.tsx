"use client";

import {
  Button,
  Navbar,
  NavbarDivider,
  NavbarGroup,
  PopoverNext,
  Tag,
} from "@blueprintjs/core";
import { useC2Store } from "@/store/c2Store";
import { t } from "@/i18n/strings";
import { formatInrCompact, formatNumberIn, formatPercent } from "@/utils/formatters";
import { TIME_OF_DAY_LABELS } from "@/engine/terrain";

export function TopNavbar() {
  const locale = useC2Store((s) => s.locale);
  const envFeed = useC2Store((s) => s.telemetry.envFeed);
  const civilCount = useC2Store((s) => s.telemetry.civilAircraft.length);
  const conformal = useC2Store((s) => s.telemetry.conformal);
  const rlStats = useC2Store((s) => s.telemetry.rlStats);
  const perf = useC2Store((s) => s.perf);
  const edgeOnly = useC2Store((s) => s.health.edgeOnly);
  const timeOfDay = useC2Store((s) => s.timeOfDay);
  const audioMuted = useC2Store((s) => s.audioMuted);
  const notificationHistory = useC2Store((s) => s.notificationHistory);
  const notificationCenterOpen = useC2Store((s) => s.notificationCenterOpen);

  const setOmnibarOpen = useC2Store((s) => s.setOmnibarOpen);
  const setEdgeOnly = useC2Store((s) => s.setEdgeOnly);
  const setTimeOfDay = useC2Store((s) => s.setTimeOfDay);
  const toggleAudioMuted = useC2Store((s) => s.toggleAudioMuted);
  const setNotificationCenterOpen = useC2Store((s) => s.setNotificationCenterOpen);

  const unackCount = notificationHistory.filter((n) => !n.acknowledged).length;
  const tempC = Math.round(envFeed?.temperatureC ?? 19);
  const rhPct = Math.round(envFeed?.humidityPct ?? 74);

  const sceneLabel =
    timeOfDay === 0
      ? t("chrome.sceneDay", locale)
      : timeOfDay === 1
        ? t("chrome.sceneDusk", locale)
        : t("chrome.sceneNight", locale);

  const nextTimeOfDay = ((timeOfDay + 1) % 3) as 0 | 1 | 2;
  const compactMetricsContent = (
    <div className="w-[260px] space-y-2 p-3 text-[12px] text-[var(--text-primary)]">
      <div className="font-semibold text-[var(--accent-predict-text)]">
        System Metrics
      </div>
      <div className="flex justify-between gap-3">
        <span className="text-[var(--text-secondary)]">Conformal Coverage</span>
        <span className="tabular-nums text-[var(--accent-civil-text)]">
          {formatPercent(conformal.liveEmpiricalCoverage, 1)}
        </span>
      </div>
      <div className="flex justify-between gap-3">
        <span className="text-[var(--text-secondary)]">Cost Exchange</span>
        <span className="tabular-nums">
          {formatInrCompact(rlStats.totalDefenseSpendInr)} / {formatInrCompact(Math.max(2400000, rlStats.destroyedThreatValueInr))}
        </span>
      </div>
      <div className="flex justify-between gap-3">
        <span className="text-[var(--text-secondary)]">Performance</span>
        <span className="tabular-nums">
          {perf.degraded ? `T${perf.tier} · ${perf.fps} fps` : "Nominal"}
        </span>
      </div>
    </div>
  );

  return (
    <header
      aria-label="System Status"
      data-testid="top-status-bar"
      className="scrim-edge-top fixed inset-x-0 top-[4px] z-[50] h-[36px] px-2"
    >
      <Navbar
        className="!h-[36px] !min-h-[36px] !flex-nowrap !overflow-hidden !border !border-[var(--surface-border)] !bg-[var(--surface-rail)] !px-2 !shadow-md backdrop-blur-md"
        style={{ borderRadius: "2px" }}
      >
        <NavbarGroup className="!h-[36px] !flex-nowrap gap-2">
          <span className="font-mono text-[13px] font-bold tracking-wider text-[var(--text-primary)]">
            {t("chrome.wordmark", locale)}{" "}
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              {t("chrome.version", locale)}
            </span>
          </span>

          <Tag
            minimal
            className="tabular-nums !border !border-[var(--surface-border)] !bg-[var(--surface-card)] !text-[11px] !text-[var(--text-secondary)] max-[1639px]:!hidden"
          >
            RAIPUR · {tempC}°C · {rhPct}% RH · {civilCount} CIVIL IFF
          </Tag>

          <Tag
            intent="warning"
            className="!text-[11px] !font-bold tracking-wider"
            data-testid="simulation-badge"
          >
            ◆ {t("chrome.simulationBadge", locale)}
          </Tag>
        </NavbarGroup>

        <NavbarGroup className="!h-[36px] !flex-nowrap gap-2">
          <Button
            small
            icon="search"
            onClick={() => setOmnibarOpen(true)}
            aria-label="Open Command Palette (⌘K)"
            title="Open Command Palette"
            className="!h-[26px] !border !border-[var(--surface-border-strong)] !bg-[var(--surface-card)] !px-2.5 !text-[12px] !text-[var(--text-secondary)] max-[1639px]:!w-[28px] max-[1639px]:!min-w-[28px] max-[1639px]:!px-1"
            text={
              <span className="flex items-center gap-2 max-[1639px]:!hidden">
                <span>{t("chrome.omnibarTrigger", locale)}</span>
                <kbd className="rounded-[2px] border border-[var(--surface-border)] px-1 font-mono text-[10px] text-[var(--text-primary)]">
                  {t("chrome.omnibarShortcut", locale)}
                </kbd>
              </span>
            }
          />

          <PopoverNext
            className="min-[1640px]:!hidden"
            placement="bottom-start"
            content={compactMetricsContent}
          >
            <Button
              small
              minimal
              icon="chart"
              aria-label="Open system metrics"
              title="System Metrics"
              className="!h-[26px] !w-[28px] !min-w-[28px] !px-1"
            />
          </PopoverNext>

          <PopoverNext
            interactionKind="click"
            placement="bottom-start"
            className="max-[1639px]:!hidden"
            content={
              <div className="w-[260px] p-3 text-[12px] text-[var(--text-primary)]">
                <div className="mb-1.5 font-semibold text-[var(--accent-predict-text)]">
                  Conformal Coverage Calibration
                </div>
                <div className="space-y-1 text-[var(--text-secondary)] tabular-nums">
                  <div className="flex justify-between">
                    <span>Target Coverage:</span>
                    <span className="text-[var(--text-primary)]">
                      {formatPercent(conformal.targetCoverage, 1)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Empirical Live:</span>
                    <span className="text-[var(--accent-civil-text)]">
                      {formatPercent(conformal.liveEmpiricalCoverage, 1)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>ACI α_t:</span>
                    <span className="text-[var(--text-primary)]">
                      {formatNumberIn(conformal.globalAlphaT, 3)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>CUSUM Regime Shift:</span>
                    <span
                      className={
                        conformal.cusumAlertActive
                          ? "text-[var(--accent-caution-text)]"
                          : "text-[var(--accent-civil-text)]"
                      }
                    >
                      {conformal.cusumAlertActive ? "◆ ACTIVE" : "● NOMINAL"}
                    </span>
                  </div>
                </div>
              </div>
            }
          >
            <Button
              small
              minimal
              aria-label="Conformal prediction coverage details"
              className="tabular-nums !h-[24px] !border !border-[var(--surface-border)] !bg-[var(--surface-card)] !px-2 !text-[11px] !text-[var(--accent-civil-text)]"
            >
              ● {t("chrome.conformalTag", locale)}{" "}
              {formatPercent(conformal.liveEmpiricalCoverage, 1)}
            </Button>
          </PopoverNext>

          <PopoverNext
            interactionKind="click"
            placement="bottom-start"
            className="max-[1639px]:!hidden"
            content={
              <div className="w-[260px] p-3 text-[12px] text-[var(--text-primary)]">
                <div className="mb-1.5 font-semibold text-[var(--accent-predict-text)]">
                  LinUCB Cost-Exchange Breakdown
                </div>
                <div className="space-y-1 text-[var(--text-secondary)] tabular-nums">
                  <div className="flex justify-between">
                    <span>Defense Spend:</span>
                    <span className="text-[var(--text-primary)]">
                      {formatInrCompact(rlStats.totalDefenseSpendInr)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Threat Value Destroyed:</span>
                    <span className="text-[var(--accent-civil-text)]">
                      {formatInrCompact(rlStats.destroyedThreatValueInr)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Cost-Exchange Ratio:</span>
                    <span className="text-[var(--accent-predict-text)]">
                      {rlStats.costExchangeRatio.toFixed(1)}×
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Kills Recorded:</span>
                    <span>{formatNumberIn(rlStats.killsRecorded)}</span>
                  </div>
                </div>
              </div>
            }
          >
            <Button
              small
              minimal
              aria-label="Cost-exchange ratio breakdown"
              className="tabular-nums !h-[24px] !border !border-[var(--surface-border)] !bg-[var(--surface-card)] !px-2 !text-[11px] !text-[var(--text-primary)]"
            >
              {t("chrome.costExchangeTag", locale)}{" "}
              {formatInrCompact(rlStats.totalDefenseSpendInr)} /{" "}
              {formatInrCompact(Math.max(2400000, rlStats.destroyedThreatValueInr))}
            </Button>
          </PopoverNext>

          {perf.degraded && (
            <Tag
              intent="warning"
              data-testid="perf-degradation-chip"
              className="tabular-nums !text-[11px] !font-semibold max-[1639px]:!hidden"
              title={`Degradation Tier ${perf.tier}: ${perf.particleBudget} particles · PiP ${perf.pipFpsCap}fps`}
            >
              ◆ {t("chrome.perfBadge", locale)} T{perf.tier} ({perf.fps}fps)
            </Tag>
          )}
        </NavbarGroup>

        <NavbarGroup align="end" className="!h-[36px] !flex-nowrap gap-1.5">
          <Button
            small
            active={edgeOnly}
            intent={edgeOnly ? "warning" : "none"}
            icon="offline"
            onClick={() => setEdgeOnly(!edgeOnly)}
            aria-pressed={edgeOnly}
            aria-label="Toggle Edge-Only Offline Fallback Mode"
            data-testid="edge-only-toggle"
            className="!h-[26px] !text-[11px] !font-semibold"
            text={
              <span className="max-[1639px]:!hidden">
                {edgeOnly ? `◆ ${t("chrome.edgeOnlyOn", locale)}` : t("chrome.edgeOnlyOff", locale)}
              </span>
            }
          />

          <Button
            small
            onClick={() => setTimeOfDay(nextTimeOfDay)}
            aria-label={`Cycle 3D World Optical Time (${TIME_OF_DAY_LABELS[timeOfDay]})`}
            data-testid="scene-day-night-toggle"
            className="!h-[26px] !text-[11px]"
            icon={timeOfDay === 2 ? "moon" : "flash"}
            text={<span className="max-[1639px]:!hidden">{sceneLabel}</span>}
          />

          <Button
            small
            active={!audioMuted}
            onClick={toggleAudioMuted}
            aria-pressed={!audioMuted}
            aria-label="Toggle Audio Mute ([M])"
            className="!h-[26px] !text-[11px]"
            icon={audioMuted ? "volume-off" : "volume-up"}
            text={
              <span className="max-[1639px]:!hidden">
                {audioMuted ? t("chrome.audioMuted", locale) : t("chrome.audioOn", locale)}
              </span>
            }
          />

          <NavbarDivider className="!mx-1 !h-[18px]" />

          <Button
            small
            active={notificationCenterOpen}
            onClick={() => setNotificationCenterOpen(!notificationCenterOpen)}
            aria-label={`Open Notification Center (${unackCount} unread)`}
            data-testid="notification-bell-button"
            className="tabular-nums !h-[26px] !text-[11px]"
            icon="notifications"
            text={
              <span className="max-[1639px]:!hidden">
                {unackCount > 99 ? "99+" : String(unackCount)}
              </span>
            }
          />
        </NavbarGroup>
      </Navbar>
    </header>
  );
}
