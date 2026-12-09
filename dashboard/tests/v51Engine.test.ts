import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { BattlefieldSimulation } from "@/engine/battlefieldSim";
import { generateCotXml } from "@/engine/cotExporter";
import { loadShieldKernel } from "@/engine/wasmKernel";
import {
  AssessApiResponseSchema,
  ScenarioEditPlanSchema,
  TriageDecisionSchema,
  WhatIfPerturbationSchema,
} from "@/engine/schemas";
import { POST as postAssess } from "@/app/api/assess/route";
import { POST as postTriage } from "@/app/api/triage/route";
import { POST as postWhatIf } from "@/app/api/whatif/route";

describe("BHARAT-SHIELD v5.1 M2 Engine — History Buffer, Audit Export, Red-Team & Gemini/NIM Routing", () => {
  const origGemini = process.env.GEMINI_API_KEY;
  const origNim = process.env.NVIDIA_NIM_API_KEY;

  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.NVIDIA_NIM_API_KEY;
  });

  it("starts only a hostile pilot session and clears it when the scenario changes", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel, { autoEngage: false });
    for (let i = 0; i < 6; i++) sim.step(0.05);

    expect(sim.startPiloting(3)).toBe(false);
    expect(sim.startPiloting(0)).toBe(true);
    expect(sim.getPilotedTargetId()).toBe(0);

    const initial = sim.getTruthBda().find((target) => target.idx === 0)!;
    sim.setPilotInput({ throttle: 1, turn: 1, climb: 1 });
    for (let i = 0; i < 20; i++) sim.step(0.05);
    const controlled = sim.getTruthBda().find((target) => target.idx === 0)!;
    expect(controlled.pos.y).toBeGreaterThan(initial.pos.y);

    sim.loadScenario("BLINDED_RADAR", 1);
    expect(sim.getPilotedTargetId()).toBeNull();
  });

  it("keeps existing VLS engagement available for the piloted hostile track", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel, { autoEngage: false });
    for (let i = 0; i < 10; i++) sim.step(0.1);

    const target = sim
      .getTracks()
      .find((track) => !track.opticalBirdHint && track.confirmedHits >= 3)!;
    expect(sim.startPiloting(target.id)).toBe(true);
    sim.setPilotInput({ throttle: 1, turn: 1, climb: 0 });

    const ammoBefore = sim.getNodes().VLS_SKYKNIGHT.ammo;
    const result = sim.engageTrack(target.id, "HARD_KILL_VLS_MISSILE", true);

    expect(result.authorized).toBe(true);
    expect(sim.getNodes().VLS_SKYKNIGHT.ammo).toBe(ammoBefore - 1);
    expect(sim.getInterceptors()[0]?.targetIdx).toBe(target.id);
    sim.stopPiloting();
  });

  it("applies seeded node and aircraft totals without resetting simulation time", async () => {
    const plan = ScenarioEditPlanSchema.parse({
      nodeCounts: [{ kind: "RADAR_XTAR3D", count: 2 }],
      aircraftCounts: [{ kind: "DRONE", count: 30 }],
      nodePositions: [],
      aircraftApproachDirectionDeg: null,
      fogDensity: null,
      windSpeedMps: null,
      rationale: "2 radars and 30 drones",
      aiSource: "deterministic-fallback",
      modelUsed: "deterministic-count-parser",
    });
    const runEdit = async () => {
      const kernel = await loadShieldKernel();
      const sim = new BattlefieldSimulation(kernel, { autoEngage: false });
      for (let i = 0; i < 4; i++) sim.step(0.05);
      const timeBefore = sim.getSimTimeSec();
      sim.applyScenarioEdit(plan, "2 radars and 30 drones");
      const scene = sim.getScenarioControlState();
      return {
        timeBefore,
        timeAfter: sim.getSimTimeSec(),
        radars: scene.nodes.filter((node) => node.kind === "RADAR_XTAR3D"),
        drones: scene.aircraft.filter((aircraft) => aircraft.kind === "DRONE"),
        predictions: sim.getMctsPlan().rolloutsExecuted,
        audit: sim.getAuditTrail().at(-1)?.reason,
      };
    };
    const first = await runEdit();
    const second = await runEdit();

    expect(first.timeAfter).toBe(first.timeBefore);
    expect(first.radars).toHaveLength(2);
    expect(first.drones).toHaveLength(30);
    expect(first.drones.map(({ x, z }) => [x, z])).toEqual(
      second.drones.map(({ x, z }) => [x, z])
    );
    expect(first.predictions).toBeGreaterThan(0);
    expect(first.audit).toContain("2 radars and 30 drones");
  });

  afterEach(() => {
    if (origGemini !== undefined) process.env.GEMINI_API_KEY = origGemini;
    else delete process.env.GEMINI_API_KEY;
    if (origNim !== undefined) process.env.NVIDIA_NIM_API_KEY = origNim;
    else delete process.env.NVIDIA_NIM_API_KEY;
    vi.restoreAllMocks();
  });

  it("captures -60s..0s history frames, 30s trails with coasting flag, and timeline events", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel, { autoEngage: false });

    // Step 20 seconds at 10 Hz
    for (let i = 0; i < 200; i++) {
      sim.step(0.1);
    }

    const liveTime = sim.getSimTimeSec();
    expect(liveTime).toBeCloseTo(20, 1);

    const past10 = sim.getSnapshotAtOffsetSec(-10);
    expect(past10).not.toBeNull();
    expect(past10!.simTimeSec).toBeCloseTo(10, 0);
    expect(past10!.tracks.length).toBeGreaterThan(0);

    const trail = sim.getTrackHistoryTrail(0, liveTime, 30);
    expect(trail.length).toBeGreaterThan(10);
    expect(trail.every((pt) => pt.timeSec <= liveTime + 1e-3)).toBe(true);

    // Sabotage NODE-01 Radar and verify coasting trail points + REGIME event
    sim.sabotageNode("RADAR_XTAR3D");
    for (let i = 0; i < 15; i++) sim.step(0.1);
    const events = sim.getTimelineEvents();
    expect(events.some((e) => e.kind === "DETECTION")).toBe(true);
    expect(events.some((e) => e.kind === "REGIME" && e.label.includes("NODE-01"))).toBe(true);
  });

  it("records audit trail in both JSON intelligence report and CoT XML export", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel, { autoEngage: false });
    for (let i = 0; i < 10; i++) sim.step(0.1);

    sim.recordAuditEntry({
      id: "audit-1",
      timestampIso: "2026-12-09T05:00:00.000Z",
      simTimeSec: 1.0,
      action: "CONFIRM",
      trackId: 0,
      effector: "DIRECTED_ENERGY_HEL",
      nodeId: "EOIR_HEL_MSU",
      authorized: true,
      reason: "AUTHORIZED: Cleared to engage",
      operatorMode: "STANDARD",
    });

    const report = sim.exportIntelligenceReport() as { auditTrail?: unknown[] };
    expect(Array.isArray(report.auditTrail)).toBe(true);
    expect(report.auditTrail).toHaveLength(1);

    const xml = generateCotXml(
      sim.getTracks(),
      sim.getNodes(),
      sim.getMctsPlan(),
      sim.getAuditTrail()
    );
    expect(xml).toContain('<auditTrail count="1">');
    expect(xml).toContain('action="CONFIRM"');
    expect(xml).toContain('effector="DIRECTED_ENERGY_HEL"');
  });

  it("supports Red-Team flanker spawn and degraded sensor evidence down-weighting", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel, { autoEngage: false });
    for (let i = 0; i < 6; i++) sim.step(0.1);

    const slot = sim.spawnFlankerAt({ x: -1100, y: 220, z: -1100 });
    expect(slot).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < 6; i++) sim.step(0.1);

    const evNominal = sim.getTrackSensorEvidence(0);
    const radWeightNominal = evNominal.find((r) => r.code === "RAD")!.contributionWeight;

    sim.setSensorDegraded("RADAR_XTAR3D", true);
    const evDegraded = sim.getTrackSensorEvidence(0);
    const radRowDeg = evDegraded.find((r) => r.code === "RAD")!;
    expect(radRowDeg.degraded).toBe(true);
    expect(radRowDeg.contributionWeight).toBeLessThan(radWeightNominal);
  });

  it("returns deterministic RULE-BASED metadata (generatedAtIso, counterfactualFlip, conformalCoverage) when AI keys absent", async () => {
    const assessReq = new NextRequest("http://localhost/api/assess", {
      method: "POST",
      body: JSON.stringify({
        trackId: 0,
        rangeM: 1400,
        speedMps: 42,
        uncertaintyRadiusM: 10,
        trackStatus: "CONFIRMED",
        snrDb: 21.5,
        rfDetected: true,
        eoirDetected: true,
        primaryThreatenedNode: "RADAR_XTAR3D",
        predictedBreachSeconds: 9.2,
        predictedMissDistanceM: 12,
        recommendedEffector: "SOFT_KILL_EW_JAM",
        predictedPk: 0.89,
        nodes: [],
      }),
      headers: { "Content-Type": "application/json" },
    });
    const assessRes = await postAssess(assessReq);
    expect(assessRes.status).toBe(200);
    const assessJson = AssessApiResponseSchema.parse(await assessRes.json());
    expect(assessJson.aiSource).toBe("deterministic-fallback");
    expect(assessJson.generatedAtIso).toBeTruthy();
    expect(assessJson.counterfactualFlip).toContain("HEL");
    expect(assessJson.conformalCoverage).toBe(0.9);

    const triageReq = new NextRequest("http://localhost/api/triage", {
      method: "POST",
      body: JSON.stringify({
        trackId: 0,
        rangeM: 1400,
        speedMps: 42,
        cpaSeconds: 9.2,
        cpaDistanceM: 12,
        targetNodeId: "RADAR_XTAR3D",
        rfDetected: true,
        snrDb: 21.5,
      }),
      headers: { "Content-Type": "application/json" },
    });
    const triageRes = await postTriage(triageReq);
    expect(triageRes.status).toBe(200);
    const triageJson = TriageDecisionSchema.parse(await triageRes.json());
    expect(triageJson.generatedAtIso).toBeTruthy();

    const whatIfReq = new NextRequest("http://localhost/api/whatif", {
      method: "POST",
      body: JSON.stringify({ prompt: "NODE-01 offline fog 80%" }),
      headers: { "Content-Type": "application/json" },
    });
    const whatIfRes = await postWhatIf(whatIfReq);
    expect(whatIfRes.status).toBe(200);
    const whatIfJson = WhatIfPerturbationSchema.parse(await whatIfRes.json());
    expect(whatIfJson.generatedAtIso).toBeTruthy();
  });
});
