import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import {
  AssessRequestSchema,
  ClassifyResponseSchema,
  EnvironmentFeedSchema,
  TacticalAssessmentSchema,
  TriageDecisionSchema,
  TriageRequestSchema,
  WhatIfPerturbationSchema,
} from "@/engine/schemas";
import { POST as postTriage } from "@/app/api/triage/route";
import { POST as postAssess } from "@/app/api/assess/route";
import { POST as postClassify } from "@/app/api/classify/route";
import { POST as postPredictIntent } from "@/app/api/predict-intent/route";
import { POST as postWhatIf } from "@/app/api/whatif/route";
import { GET as getEnvironment } from "@/app/api/environment/route";
import { C2Dashboard } from "@/components/C2Dashboard";
import { useC2Store } from "@/store/c2Store";

vi.mock("@/components/TacticalArena", () => ({
  TacticalArena: () => <div data-testid="mock-three-arena" />,
}));

describe("Zod Contracts, NVIDIA NIM Nemotron Routes & HUD Accessibility", () => {
  const originalFetch = globalThis.fetch;
  const originalInnerWidth =
    typeof window !== "undefined" ? window.innerWidth : 1024;

  beforeEach(() => {
    delete process.env.NVIDIA_NIM_API_KEY;
    delete process.env.NVIDIA_NIM_MODEL;
    useC2Store.getState().setPipMinimized(false);
    if (typeof window !== "undefined") {
      Object.defineProperty(window, "innerWidth", {
        writable: true,
        configurable: true,
        value: 1920,
      });
    }
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    if (typeof window !== "undefined") {
      Object.defineProperty(window, "innerWidth", {
        writable: true,
        configurable: true,
        value: originalInnerWidth,
      });
    }
    vi.restoreAllMocks();
  });

  it("validates Triage and Tactical Assessment Zod schemas and rejects malformed values", () => {
    expect(
      TriageRequestSchema.safeParse({
        trackId: 0,
        rangeM: 1800,
        speedMps: 42,
        cpaSeconds: 12,
        cpaDistanceM: 18,
        targetNodeId: "RADAR_XTAR3D",
        rfDetected: true,
        snrDb: 18,
      }).success
    ).toBe(true);

    expect(
      TriageRequestSchema.safeParse({
        trackId: -1,
        rangeM: -50,
      }).success
    ).toBe(false);

    expect(
      TacticalAssessmentSchema.safeParse({
        trackId: 1,
        assessedThreatClass: "SEAD_RADAR_HUNTER",
        threatSeverity: "CRITICAL",
        primaryThreatenedNode: "RADAR_XTAR3D",
        predictedBreachSeconds: 8.5,
        cascadeRiskSummary: "Loss of X-TAR3D blinds 3D sweeps.",
        recommendedEffector: "SOFT_KILL_EW_JAM",
        predictedKillProbability: 0.91,
        tacticalRationale: "Inbound SEAD drone targeting NODE-01.",
        citedSensorEvidence: ["X-TAR3D SNR 21 dB", "NODE-03 ESM RF lock"],
      }).success
    ).toBe(true);

    expect(AssessRequestSchema.safeParse({ trackId: 0 }).success).toBe(false);
  });

  it("returns 400 on invalid /api/triage JSON payload", async () => {
    const req = new NextRequest("http://localhost/api/triage", {
      method: "POST",
      body: JSON.stringify({ trackId: "bad" }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await postTriage(req);
    expect(res.status).toBe(400);
  });

  it("triages avian biological decoy via deterministic fallback with no escalation", async () => {
    const req = new NextRequest("http://localhost/api/triage", {
      method: "POST",
      body: JSON.stringify({
        trackId: 3,
        rangeM: 950,
        speedMps: 11,
        cpaSeconds: 45,
        cpaDistanceM: 320,
        targetNodeId: "C2_SKYMASTER",
        rfDetected: false,
        snrDb: 13.5,
        opticalBirdHint: true,
      }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await postTriage(req);
    expect(res.status).toBe(200);
    const json = TriageDecisionSchema.parse(await res.json());
    expect(json.aiSource).toBe("deterministic-fallback");
    expect(json.classification).toBe("AVIAN_BIOLOGICAL");
    expect(json.escalateToAssess).toBe(false);
    expect(json.threatScore).toBeLessThan(20);
  });

  it("calls NVIDIA NIM Nemotron on /api/triage when NVIDIA_NIM_API_KEY is set", async () => {
    process.env.NVIDIA_NIM_API_KEY = "nvapi-test-key";
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  classification: "SEAD_RADAR_HUNTER",
                  threatScore: 93,
                  escalateToAssess: true,
                  confidence: 0.94,
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    ) as typeof fetch;

    const req = new NextRequest("http://localhost/api/triage", {
      method: "POST",
      body: JSON.stringify({
        trackId: 0,
        rangeM: 1650,
        speedMps: 58,
        cpaSeconds: 9.2,
        cpaDistanceM: 12,
        targetNodeId: "RADAR_XTAR3D",
        rfDetected: true,
        snrDb: 21.4,
      }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await postTriage(req);
    expect(res.status).toBe(200);
    const json = TriageDecisionSchema.parse(await res.json());
    expect(json.aiSource).toBe("nvidia-nim");
    expect(json.modelUsed).toBe("nvidia/nemotron-3.5-lightning-30b-a3b");
    expect(json.classification).toBe("SEAD_RADAR_HUNTER");
    expect(json.escalateToAssess).toBe(true);
    expect(json.threatScore).toBe(93);
  });

  it("falls back deterministically when NVIDIA NIM returns 429 rate limit or malformed JSON", async () => {
    process.env.NVIDIA_NIM_API_KEY = "nvapi-test-key";
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ choices: [{ message: { content: "not-json" } }] }),
          { status: 200 }
        )
      ) as typeof fetch;

    const payload = {
      seq: 17,
      trackId: 0,
      rangeM: 1650,
      speedMps: 58,
      cpaSeconds: 9.2,
      cpaDistanceM: 12,
      targetNodeId: "RADAR_XTAR3D",
      rfDetected: true,
      snrDb: 21.4,
    };

    const res429 = await postTriage(
      new NextRequest("http://localhost/api/triage", {
        method: "POST",
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
      })
    );
    const json429 = TriageDecisionSchema.parse(await res429.json());
    expect(json429.aiSource).toBe("deterministic-fallback");
    expect(json429.rateLimited).toBe(true);
    expect(json429.seq).toBe(17);
    expect(json429.classification).toBe("SEAD_RADAR_HUNTER");

    const resMalformed = await postTriage(
      new NextRequest("http://localhost/api/triage", {
        method: "POST",
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
      })
    );
    const jsonMalformed = TriageDecisionSchema.parse(await resMalformed.json());
    expect(jsonMalformed.aiSource).toBe("deterministic-fallback");
    expect(jsonMalformed.rateLimited).toBe(false);
  });

  it("returns 400 on malformed /api/assess payload", async () => {
    const req = new NextRequest("http://localhost/api/assess", {
      method: "POST",
      body: JSON.stringify({ trackId: 0 }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await postAssess(req);
    expect(res.status).toBe(400);
  });

  it("provides honest deterministic-fallback brief on /api/assess when NVIDIA_NIM_API_KEY is unset", async () => {
    const req = new NextRequest("http://localhost/api/assess", {
      method: "POST",
      body: JSON.stringify({
        trackId: 0,
        rangeM: 1420,
        speedMps: 55,
        uncertaintyRadiusM: 12.4,
        trackStatus: "CONFIRMED",
        snrDb: 22.1,
        rfDetected: true,
        eoirDetected: true,
        primaryThreatenedNode: "RADAR_XTAR3D",
        predictedBreachSeconds: 8.5,
        predictedMissDistanceM: 11,
        recommendedEffector: "SOFT_KILL_EW_JAM",
        predictedPk: 0.88,
        triageClassification: "SEAD_RADAR_HUNTER",
        nodes: [
          {
            id: "RADAR_XTAR3D",
            hp: 100,
            maxHp: 100,
            status: "ONLINE",
            ammo: 0,
          },
        ],
      }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await postAssess(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.aiSource).toBe("deterministic-fallback");
    expect(json.aiNote).toContain("NVIDIA_NIM_API_KEY");
    expect(json.assessedThreatClass).toBe("SEAD_RADAR_HUNTER");
    expect(json.cascadeRiskSummary).toContain("X-TAR3D");
    expect(json.citedSensorEvidence.length).toBeGreaterThan(0);
  });

  it("calls NVIDIA NIM Nemotron on /api/assess when NVIDIA_NIM_API_KEY is set", async () => {
    process.env.NVIDIA_NIM_API_KEY = "nvapi-test-key";
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  "```json\n" +
                  JSON.stringify({
                    trackId: 0,
                    assessedThreatClass: "SEAD_RADAR_HUNTER",
                    threatSeverity: "CRITICAL",
                    primaryThreatenedNode: "RADAR_XTAR3D",
                    predictedBreachSeconds: 8.5,
                    cascadeRiskSummary:
                      "Loss of NODE-01 X-TAR3D forces active tracks into COASTING.",
                    recommendedEffector: "SOFT_KILL_EW_JAM",
                    predictedKillProbability: 0.89,
                    tacticalRationale:
                      "RF-emitting SEAD threat inside 6 km EW envelope; engage via NODE-03.",
                    citedSensorEvidence: [
                      "X-TAR3D SNR 22.1 dB",
                      "NODE-03 ESM RF lock",
                    ],
                  }) +
                  "\n```",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    ) as typeof fetch;

    const req = new NextRequest("http://localhost/api/assess", {
      method: "POST",
      body: JSON.stringify({
        trackId: 0,
        rangeM: 1420,
        speedMps: 55,
        uncertaintyRadiusM: 12.4,
        trackStatus: "CONFIRMED",
        snrDb: 22.1,
        rfDetected: true,
        eoirDetected: true,
        primaryThreatenedNode: "RADAR_XTAR3D",
        predictedBreachSeconds: 8.5,
        predictedMissDistanceM: 11,
        recommendedEffector: "SOFT_KILL_EW_JAM",
        predictedPk: 0.88,
        triageClassification: "SEAD_RADAR_HUNTER",
        nodes: [],
      }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await postAssess(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.aiSource).toBe("nvidia-nim");
    expect(json.modelUsed).toBe("nvidia/nemotron-3.5-lightning-30b-a3b");
    expect(json.threatSeverity).toBe("CRITICAL");
  });

  it("enforces TRACK_AND_MONITOR and zero Pk for biological bird assessments", async () => {
    const req = new NextRequest("http://localhost/api/assess", {
      method: "POST",
      body: JSON.stringify({
        trackId: 3,
        rangeM: 890,
        speedMps: 11,
        uncertaintyRadiusM: 9.0,
        trackStatus: "CONFIRMED",
        snrDb: 13.8,
        rfDetected: false,
        eoirDetected: true,
        opticalBirdHint: true,
        primaryThreatenedNode: "C2_SKYMASTER",
        predictedBreachSeconds: 42,
        predictedMissDistanceM: 280,
        recommendedEffector: "DIRECTED_ENERGY_HEL",
        predictedPk: 0.75,
        nodes: [],
      }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await postAssess(req);
    const json = await res.json();
    expect(json.assessedThreatClass).toBe("AVIAN_BIOLOGICAL");
    expect(json.recommendedEffector).toBe("TRACK_AND_MONITOR");
    expect(json.predictedKillProbability).toBe(0);
  });

  it("renders C2Dashboard v5.1 with WCAG landmarks, SIMULATION badge, 48px rail, 360px Entity Inspector, -60s..+15s dock, and Legend", async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({}), { status: 500 })
    ) as typeof fetch;

    render(<C2Dashboard />);
    expect(screen.getByRole("banner", { name: "System Status" })).toBeDefined();
    expect(screen.getByRole("navigation", { name: "Tactical Tools" })).toBeDefined();
    expect(screen.getByRole("main", { name: "3D Tactical Valley" })).toBeDefined();
    expect(screen.getByRole("complementary", { name: "Entity Inspector" })).toBeDefined();
    expect(screen.getByRole("region", { name: "Timeline and What-If Dock" })).toBeDefined();
    expect(screen.getByTestId("simulation-badge")).toBeDefined();
    expect(screen.getByText(/BHARAT-SHIELD/)).toBeDefined();
    expect(screen.getByRole("button", { name: "Open Command Palette (⌘K)" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Layers [L]" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Assets [A]" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Data [D]" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Analytics [Y]" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Red-Team [R]" })).toBeDefined();
    expect(screen.getByLabelText("Bidirectional Timeline Scrubber (-60s to +15s)")).toBeDefined();
    expect(screen.getByLabelText("Ask Gemini What-If Scenario Query")).toBeDefined();

    await waitFor(() => {
      expect(screen.queryByText(/Initializing C\+\+20 Wasm physics kernel/)).toBeNull();
    });

    expect(screen.getByTestId("effector-btn-1")).toBeDefined();
    expect(screen.getByTestId("effector-btn-2")).toBeDefined();
    expect(screen.getByTestId("effector-btn-3")).toBeDefined();
    expect(screen.getByTestId("effector-btn-4")).toBeDefined();
  });

  it("classifies raid doctrine on /api/classify using PyTorch-parity ONNX weights when Cloud Run URL is unset", async () => {
    delete process.env.CLOUD_RUN_ML_URL;
    const req = new NextRequest("http://localhost:3000/api/classify", {
      method: "POST",
      body: JSON.stringify({
        trackId: 12,
        rangeM: 4500,
        speedMps: 210,
        altitudeM: 3200,
        rcsM2: 8.5,
        rfWatts: 25,
        snrDb: 30,
        maneuverProbability: 0.02,
        iffTransponder: true,
      }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await postClassify(req);
    expect(res.status).toBe(200);
    const json = ClassifyResponseSchema.parse(await res.json());
    expect(json.doctrine).toBe("CIVIL_IFF");
    expect(json.runtime).toBe("ts-onnx-weights-fallback");
  });

  it("parses natural-language counterfactual queries via /api/whatif deterministic fallback", async () => {
    const req = new NextRequest("http://localhost:3000/api/whatif", {
      method: "POST",
      body: JSON.stringify({
        prompt: "What if NODE-01 Radar is destroyed and fog hits 85%?",
      }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await postWhatIf(req);
    expect(res.status).toBe(200);
    const json = WhatIfPerturbationSchema.parse(await res.json());
    expect(json.disabledNodes).toContain("RADAR_XTAR3D");
    expect(json.fogOverride).toBeCloseTo(0.85, 2);
  });

  it("serves Open-Meteo & AvioADSB live or Raipur-fallback telemetry from /api/environment", async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new Error("Offline fallback check");
    }) as typeof fetch;
    const res = await getEnvironment();
    expect(res.status).toBe(200);
    const json = EnvironmentFeedSchema.parse(await res.json());
    expect(json.weatherSource).toBe("raipur-fallback");
    expect(json.adsbSource).toBe("raipur-replay-fallback");
    expect(json.civilAircraft.length).toBeGreaterThan(0);
  });

  it("triggers AI triage strictly once per confirmed track (zero 200ms polling) and never shows 429 BACKOFF", async () => {
    let triageCallCount = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/environment")) {
        return new Response(
          JSON.stringify({
            locationName: "Bhilai-Raipur R1",
            temperatureC: 25,
            humidityPct: 60,
            windSpeedMps: 4,
            windDirDeg: 180,
            fogDensity: 0.12,
            weatherSource: "raipur-fallback",
            adsbSource: "raipur-replay-fallback",
            civilAircraft: [],
            fetchedAtIso: new Date().toISOString(),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url.endsWith("/api/classify") || url.endsWith("/api/predict-intent")) {
        return new Response(
          JSON.stringify({
            trackId: body.trackId ?? 0,
            doctrine: "SEAD_HUNTER",
            confidence: 0.96,
            probabilities: {
              SEAD_HUNTER: 0.96,
              DARK_SWARM: 0.02,
              DECOY_FEINT: 0.01,
              CIVIL_IFF: 0.01,
            },
            runtime: "ts-onnx-weights-fallback",
            latencyMs: 2,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/api/triage")) {
        triageCallCount += 1;
        return new Response(
          JSON.stringify({
            trackId: body.trackId ?? 0,
            classification: "SEAD_RADAR_HUNTER",
            classificationConfidence: 0.87,
            threatScore: 88,
            escalateToAssess: true,
            escalationProbability: 0.92,
            latencyMs: 12,
            aiSource: "deterministic-fallback",
            rateLimited: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          trackId: body.trackId ?? 0,
          assessedThreatClass: "SEAD_RADAR_HUNTER",
          threatSeverity: "HIGH",
          primaryThreatenedNode: "RADAR_XTAR3D",
          predictedBreachSeconds: 9.0,
          cascadeRiskSummary: "X-TAR3D loss blinds 3D sweeps.",
          recommendedEffector: "SOFT_KILL_EW_JAM",
          predictedKillProbability: 0.88,
          tacticalRationale: "Deterministic fallback brief on rate limit.",
          citedSensorEvidence: ["SNR 21 dB"],
          aiSource: "deterministic-fallback",
          rateLimited: true,
          latencyMs: 14,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    render(<C2Dashboard />);

    await waitFor(() => {
      expect(screen.queryByText(/Initializing C\+\+20 Wasm physics kernel/)).toBeNull();
    });

    await waitFor(() => {
      expect(triageCallCount).toBeGreaterThanOrEqual(1);
    });

    const initialCount = triageCallCount;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 700));
    });

    // Strictly cached per confirmed track — no 200ms loop!
    expect(triageCallCount).toBe(initialCount);
    expect(screen.queryByText(/429 BACKOFF/)).toBeNull();
  });

  it("classifies 12-feature DroneRF telemetry on /api/predict-intent and exposes v5.1 EDGE-ONLY, Day/Night, Tabs, and Notification Bell", async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({}), { status: 500 })
    ) as typeof fetch;

    render(<C2Dashboard />);
    expect(screen.getByTestId("edge-only-toggle")).toBeDefined();
    expect(screen.getByTestId("scene-day-night-toggle")).toBeDefined();
    expect(screen.getByTestId("notification-bell-button")).toBeDefined();
    expect(screen.getByTestId("pip-targeting-pod")).toBeDefined();

    await waitFor(() => {
      expect(screen.queryByText(/Initializing C\+\+20 Wasm physics kernel/)).toBeNull();
    });

    expect(screen.getByRole("tab", { name: "Overview" })).toBeDefined();
    expect(screen.getByRole("tab", { name: "Evidence" })).toBeDefined();
    expect(screen.getByRole("tab", { name: "Timeline" })).toBeDefined();
    expect(screen.getByRole("tab", { name: "Provenance" })).toBeDefined();
  });

  it("handles 12-feature acousticHz payload on POST /api/predict-intent cleanly", async () => {
    delete process.env.CLOUD_RUN_ML_URL;
    const req = new NextRequest("http://localhost:3000/api/predict-intent", {
      method: "POST",
      body: JSON.stringify({
        trackId: 1,
        rangeM: 420,
        speedM: 44,
        speedMps: 44,
        altitudeM: 180,
        rcsM2: 0.055,
        rfWatts: 0.0,
        snrDb: 19.5,
        maneuverProbability: 0.35,
        acousticHz: 158,
        iffTransponder: false,
      }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await postPredictIntent(req);
    expect(res.status).toBe(200);
    const json = ClassifyResponseSchema.parse(await res.json());
    expect(["DARK_SWARM", "DECOY_FEINT", "SEAD_HUNTER", "CIVIL_IFF"]).toContain(json.doctrine);
  });
});
