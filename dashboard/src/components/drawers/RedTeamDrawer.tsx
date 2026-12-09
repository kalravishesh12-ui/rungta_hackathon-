"use client";

import { useState } from "react";
import { Button, Callout, Dialog, Tag } from "@blueprintjs/core";
import { useC2Store } from "@/store/c2Store";
import {
  SCENARIO_ORDER,
  TACTICAL_SCENARIOS,
  type ScenarioId,
} from "@/engine/scenarios";
import type { NodeId } from "@/types/v51";
import { formatTrackLabel } from "@/utils/formatters";

export interface RedTeamDrawerProps {
  onSelectScenario: (id: ScenarioId) => void;
  onSabotageNode: (nodeId: NodeId) => void;
  onToggleDegradeSensor: (nodeId: NodeId) => void;
  onSpawnDarkFlanker: () => void;
  degradedSensors: NodeId[];
  selectedHostileTrackId: number | null;
  pilotedTrackId: number | null;
  onStartPiloting: (trackId: number) => void;
  onStopPiloting: () => void;
}

type PendingAction =
  | { kind: "SCENARIO"; id: ScenarioId; title: string; detail: string }
  | { kind: "SABOTAGE"; nodeId: NodeId; title: string; detail: string }
  | { kind: "DEGRADE"; nodeId: NodeId; title: string; detail: string }
  | { kind: "FLANKER"; title: string; detail: string };

export function RedTeamDrawer({
  onSelectScenario,
  onSabotageNode,
  onToggleDegradeSensor,
  onSpawnDarkFlanker,
  degradedSensors,
  selectedHostileTrackId,
  pilotedTrackId,
  onStartPiloting,
  onStopPiloting,
}: RedTeamDrawerProps) {
  const scenarioId = useC2Store((s) => s.telemetry.scenarioId);
  const nodes = useC2Store((s) => s.telemetry.nodes);
  const [confirmAction, setConfirmAction] = useState<PendingAction | null>(null);

  const esmDegraded = degradedSensors.includes("ESM_RF_JAMMER");

  const handleConfirm = () => {
    if (!confirmAction) return;
    if (confirmAction.kind === "SCENARIO") {
      onSelectScenario(confirmAction.id);
    } else if (confirmAction.kind === "SABOTAGE") {
      onSabotageNode(confirmAction.nodeId);
    } else if (confirmAction.kind === "DEGRADE") {
      onToggleDegradeSensor(confirmAction.nodeId);
    } else if (confirmAction.kind === "FLANKER") {
      onSpawnDarkFlanker();
    }
    setConfirmAction(null);
  };

  return (
    <div className="flex flex-col gap-4">
      <Callout intent="warning" title="Adversarial Simulation Controls">
        All Red-Team mutations alter live physics/sensor states and require confirmation.
      </Callout>

      <div>
        <div className="label-micro mb-1.5">Hostile Drone Pilot</div>
        <div className="rounded-[2px] border border-[var(--accent-caution-stroke)] bg-[var(--surface-card)] p-3">
          {pilotedTrackId !== null ? (
            <div className="space-y-2" aria-live="polite">
              <p className="m-0 text-[12px] font-semibold text-[var(--accent-caution-text)]">
                PILOTING {formatTrackLabel(pilotedTrackId)}
              </p>
              <p className="m-0 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                Third-person flight controls are active. Existing sensors and defenses continue to respond.
              </p>
              <Button
                small
                fill
                intent="danger"
                text={`Stop Piloting ${formatTrackLabel(pilotedTrackId)}`}
                data-testid="stop-piloting-button"
                onClick={onStopPiloting}
              />
            </div>
          ) : (
            <div className="space-y-2">
              <p className="m-0 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                Select an active hostile track, then pilot it while the defense simulation runs.
              </p>
              <p className="m-0 font-mono text-[10px] text-[var(--text-tertiary)]">
                W/S SPEED · A/D TURN · Q/E ALTITUDE · ESC EXIT
              </p>
              <Button
                small
                fill
                intent="primary"
                icon="play"
                disabled={selectedHostileTrackId === null}
                text={
                  selectedHostileTrackId === null
                    ? "Select an Active Hostile"
                    : `Start Piloting ${formatTrackLabel(selectedHostileTrackId)}`
                }
                data-testid="start-piloting-button"
                onClick={() => {
                  if (selectedHostileTrackId !== null) {
                    onStartPiloting(selectedHostileTrackId);
                  }
                }}
              />
            </div>
          )}
        </div>
      </div>

      <div>
        <div className="label-micro mb-1.5">Tactical Scenario</div>
        <div className="space-y-1.5">
          {SCENARIO_ORDER.map((id) => {
            const def = TACTICAL_SCENARIOS[id];
            const active = scenarioId === id;
            return (
              <Button
                key={id}
                small
                fill
                active={active}
                intent={active ? "primary" : "none"}
                aria-label={`Select Scenario ${def.shortTitle}`}
                onClick={() =>
                  setConfirmAction({
                    kind: "SCENARIO",
                    id,
                    title: `Switch to ${def.shortTitle}?`,
                    detail: def.description,
                  })
                }
                className="!justify-between !text-[12px]"
              >
                <span>{def.shortTitle}</span>
                {active && (
                  <Tag minimal intent="primary" className="!text-[10px]">
                    ACTIVE
                  </Tag>
                )}
              </Button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="label-micro mb-1.5">Red-Team Sabotage Actions</div>
        <div className="space-y-1.5">
          <Button
            small
            fill
            intent="danger"
            icon="offline"
            disabled={nodes.RADAR_XTAR3D.hp <= 0}
            text="Sabotage NODE-01 X-TAR3D Radar"
            onClick={() =>
              setConfirmAction({
                kind: "SABOTAGE",
                nodeId: "RADAR_XTAR3D",
                title: "Sabotage NODE-01 Radar?",
                detail:
                  "Forces X-TAR3D HP to 0, blinds 3D sweeps, and triggers COASTING failover.",
              })
            }
          />
          <Button
            small
            fill
            intent="warning"
            icon="warning-sign"
            text={
              esmDegraded
                ? "Restore NODE-03 ESM RF Array"
                : "Degrade NODE-03 ESM RF Array"
            }
            onClick={() =>
              setConfirmAction({
                kind: "DEGRADE",
                nodeId: "ESM_RF_JAMMER",
                title: esmDegraded
                  ? "Restore NODE-03 ESM Sensor?"
                  : "Degrade NODE-03 ESM Sensor?",
                detail:
                  "Marks ESM passive RF evidence DEGRADED and down-weights its fusion contribution.",
              })
            }
          />
          <Button
            small
            fill
            intent="warning"
            icon="new-object"
            text="Spawn Dark Flanker (NE Ridge)"
            onClick={() =>
              setConfirmAction({
                kind: "FLANKER",
                title: "Spawn RF-Silent Dark Flanker?",
                detail:
                  "Injects a low-RCS fiber-optic flanker drone from the NE ridge targeting NODE-01.",
              })
            }
          />
        </div>
      </div>

      <Dialog
        isOpen={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        title={confirmAction?.title ?? "Confirm Red-Team Action"}
        portalClassName="v51-dialog-portal"
        style={{ width: 420 }}
        className="bp6-dark !max-w-[92vw] !bg-[var(--surface-popover)] !text-[var(--text-primary)]"
      >
        <div className="p-4">
          <p className="m-0 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            {confirmAction?.detail}
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <Button small text="Cancel" onClick={() => setConfirmAction(null)} />
            <Button
              small
              intent="warning"
              text="Confirm Mutation"
              data-testid="confirm-redteam-dialog-btn"
              onClick={handleConfirm}
            />
          </div>
        </div>
      </Dialog>
    </div>
  );
}
