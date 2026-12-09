import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { FusedTrack } from "@/engine/ekfPredictor";
import { AssetsDrawer } from "@/components/drawers/AssetsDrawer";
import { EntityInspector } from "@/components/inspector/EntityInspector";
import { RedTeamDrawer } from "@/components/drawers/RedTeamDrawer";
import { LayersDrawer } from "@/components/drawers/LayersDrawer";
import { TacticalSummaryTable } from "@/components/overlays/TacticalSummaryTable";
import { useC2Store } from "@/store/c2Store";

const originalStoreState = useC2Store.getState();

function makeTrack(overrides: Partial<FusedTrack> = {}): FusedTrack {
  return {
    id: 0,
    pos: { x: 800, y: 120, z: 0 },
    vel: { x: -45, y: -2, z: 0 },
    acc: { x: 0, y: 0, z: 0 },
    covariance: new Array(36).fill(0),
    uncertaintyRadiusM: 12,
    confirmedHits: 6,
    status: "CONFIRMED",
    snrDb: 24,
    rfDetected: false,
    eoirDetected: true,
    radarDetected: true,
    opticalBirdHint: false,
    iffConfirmed: false,
    jsDb: 0,
    laserEnergyNorm: 0,
    jamProgressNorm: 0,
    targetStatusObs: 0,
    lastMahalanobisSq: 0.4,
    lastUpdateAgeSec: 0,
    predictedPath: [],
    ...overrides,
  };
}

function renderInspector(track: FusedTrack) {
  const state = useC2Store.getState();
  useC2Store.setState({
    selectedEntity: { kind: "track", id: track.id },
    telemetry: {
      ...state.telemetry,
      ready: true,
      tracks: [track],
    },
    ai: {
      ...state.ai,
      assessByTrack: {
        [track.id]: {
          trackId: track.id,
          assessedThreatClass: "SWARM_FPV_KAMIKAZE",
          threatSeverity: "HIGH",
          primaryThreatenedNode: "RADAR_XTAR3D",
          predictedBreachSeconds: 12,
          cascadeRiskSummary: "Test assessment",
          recommendedEffector: "DIRECTED_ENERGY_HEL",
          predictedKillProbability: 0.8,
          tacticalRationale: "Test rationale",
          citedSensorEvidence: ["EO/IR lock"],
          aiSource: "deterministic-fallback",
          latencyMs: 1,
        },
      },
    },
  });

  return render(
    <EntityInspector
      evidenceRows={[]}
      objectEvents={[]}
      reducedMotion={false}
      onArmOrConfirm={() => {}}
      onFocusEntity={() => {}}
      onJumpTimelineToSimSec={() => {}}
      onRetryAiAssess={() => {}}
      onExportSelectedJson={() => {}}
    />
  );
}

describe("UI values reflect their actual data sources", () => {
  afterEach(() => {
    cleanup();
    useC2Store.setState(originalStoreState, true);
  });

  it("does not show a confidence percentage for an affiliation without one", () => {
    renderInspector(makeTrack());

    expect(screen.getByTestId("entity-inspector").textContent).not.toContain(
      "HOSTILE 92%"
    );
  });

  it("does not display a sentinel as a real breach countdown when TEWA is unavailable", () => {
    renderInspector(makeTrack());

    expect(screen.getByTestId("entity-inspector").textContent).not.toContain(
      "T−99.0 s"
    );
  });

  it("describes an RF-silent track without guessing its physical link", () => {
    renderInspector(makeTrack({ rfDetected: false }));

    const inspectorText = screen.getByTestId("entity-inspector").textContent ?? "";
    expect(inspectorText).toContain("RF SILENT");
    expect(inspectorText).not.toContain("Dark Fiber-Optic");
  });

  it("does not invent an asset update age from simulation time", () => {
    render(<AssetsDrawer onFocusNode={() => {}} />);

    expect(
      screen.getByRole("table", { name: "Battery Assets Table" }).textContent
    ).not.toContain("s ago:");
  });

  it("exposes asset selection as a keyboard-operable button", () => {
    const onFocusNode = vi.fn();
    render(<AssetsDrawer onFocusNode={onFocusNode} />);
    const selectButton = screen.getByRole("button", {
      name: "Focus NODE-01 X-TAR3D Search Radar",
    });

    expect(selectButton.tagName).toBe("BUTTON");
    fireEvent.click(selectButton);

    expect(useC2Store.getState().selectedEntity).toEqual({
      kind: "node",
      id: "RADAR_XTAR3D",
    });
    expect(onFocusNode).toHaveBeenCalledWith("RADAR_XTAR3D");
  });

  it("does not sort or display an unavailable ETA as 99 seconds", () => {
    const state = useC2Store.getState();
    useC2Store.setState({
      telemetry: {
        ...state.telemetry,
        tracks: [makeTrack()],
        tewaByTrack: {},
      },
    });
    render(<TacticalSummaryTable />);
    fireEvent.click(screen.getByTestId("skip-to-track-list"));

    expect(screen.getByTestId("tactical-summary-table").textContent).not.toContain(
      "99.0 s"
    );
  });

  it("starts piloting the selected active hostile from Red-Team controls", () => {
    const onStartPiloting = vi.fn();
    render(
      <RedTeamDrawer
        onSelectScenario={() => {}}
        onSabotageNode={() => {}}
        onToggleDegradeSensor={() => {}}
        onSpawnDarkFlanker={() => {}}
        degradedSensors={[]}
        selectedHostileTrackId={3}
        pilotedTrackId={null}
        onStartPiloting={onStartPiloting}
        onStopPiloting={() => {}}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Start Piloting TRK-04" }));

    expect(onStartPiloting).toHaveBeenCalledWith(3);
  });

  it("offers a stop action for the currently piloted hostile", () => {
    const onStopPiloting = vi.fn();
    render(
      <RedTeamDrawer
        onSelectScenario={() => {}}
        onSabotageNode={() => {}}
        onToggleDegradeSensor={() => {}}
        onSpawnDarkFlanker={() => {}}
        degradedSensors={[]}
        selectedHostileTrackId={null}
        pilotedTrackId={3}
        onStartPiloting={() => {}}
        onStopPiloting={onStopPiloting}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Stop Piloting TRK-04" }));

    expect(onStopPiloting).toHaveBeenCalledOnce();
  });

  it("keeps layer opacity sliders keyboard and touch accessible without hover", () => {
    const onChangeLayerOpacity = vi.fn();
    render(
      <LayersDrawer
        layerOpacity={{ viewshed: 1, particles: 0.5, ghostFutures: 0.75 }}
        cameraLocked={false}
        onChangeLayerOpacity={onChangeLayerOpacity}
      />
    );

    expect(
      screen.getByRole("slider", { name: "Viewshed shadows (Amber) opacity" })
    ).toBeTruthy();
    expect(
      screen.getByRole("slider", { name: "Particle clouds (2,048-SIR) opacity" })
    ).toBeTruthy();
    expect(
      screen.getByRole("slider", { name: "Ghost futures & MCTS opacity" })
    ).toBeTruthy();
  });
});
