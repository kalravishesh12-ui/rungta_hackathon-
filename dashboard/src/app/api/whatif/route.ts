import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callGeminiFunction } from "@/engine/geminiClient";
import {
  NodeIdSchema,
  ScenarioEditPlanSchema,
  WhatIfRequestSchema,
  type NodeId,
  type ScenarioEditPlan,
} from "@/engine/schemas";

const RawScenarioEditSchema = z.object({
  nodeCounts: z
    .array(z.object({ kind: NodeIdSchema, count: z.number().int().min(1).max(16) }))
    .max(6)
    .default([]),
  aircraftCounts: z
    .array(
      z.object({
        kind: z.enum(["DRONE", "AVIAN", "CIVIL"]),
        count: z.number().int().min(0).max(64),
      })
    )
    .max(3)
    .default([]),
  nodePositions: z
    .array(
      z.object({
        kind: NodeIdSchema,
        positions: z
          .array(z.object({ x: z.number().min(-12000).max(12000), z: z.number().min(-12000).max(12000) }))
          .max(16),
      })
    )
    .max(6)
    .default([]),
  aircraftApproachDirectionDeg: z.number().min(0).max(360).nullable().default(null),
  fogDensity: z.number().min(0).max(1).nullable().default(null),
  windSpeedMps: z.number().min(0).max(40).nullable().default(null),
  rationale: z.string().min(1).max(320),
  clarification: z.string().max(240).optional(),
});

const NODE_KINDS = [
  "RADAR_XTAR3D",
  "EOIR_HEL_MSU",
  "ESM_RF_JAMMER",
  "VLS_SKYKNIGHT",
  "CIWS_35MM_GUN",
  "C2_SKYMASTER",
] as const;
const AIRCRAFT_KINDS = ["DRONE", "AVIAN", "CIVIL"] as const;

const TOOL_PARAMETERS = {
  type: "object",
  properties: {
    nodeCounts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: NODE_KINDS },
          count: { type: "integer", minimum: 1, maximum: 16 },
        },
        required: ["kind", "count"],
      },
    },
    aircraftCounts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: AIRCRAFT_KINDS },
          count: { type: "integer", minimum: 0, maximum: 64 },
        },
        required: ["kind", "count"],
      },
    },
    nodePositions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: NODE_KINDS },
          positions: {
            type: "array",
            maxItems: 16,
            items: {
              type: "object",
              properties: {
                x: { type: "number", minimum: -12000, maximum: 12000 },
                z: { type: "number", minimum: -12000, maximum: 12000 },
              },
              required: ["x", "z"],
            },
          },
        },
        required: ["kind", "positions"],
      },
    },
    aircraftApproachDirectionDeg: { type: "number", minimum: 0, maximum: 360, nullable: true },
    fogDensity: { type: "number", minimum: 0, maximum: 1, nullable: true },
    windSpeedMps: { type: "number", minimum: 0, maximum: 40, nullable: true },
    rationale: { type: "string" },
    clarification: { type: "string" },
  },
  required: ["rationale"],
  additionalProperties: false,
};

export function parseScenarioEditFallback(prompt: string) {
  const lower = prompt.toLowerCase();
  const nodeCounts: Array<{ kind: NodeId; count: number }> = [];
  const aircraftCounts: Array<{ kind: "DRONE" | "AVIAN" | "CIVIL"; count: number }> = [];
  const addNode = (kind: NodeId, patterns: RegExp[]) => {
    for (const pattern of patterns) {
      const match = lower.match(pattern);
      if (match) {
        nodeCounts.push({ kind, count: Number(match[1]) });
        return;
      }
    }
  };

  addNode("RADAR_XTAR3D", [/\b(\d{1,2})\s*(?:x\s*)?radars?\b/, /\b(\d{1,2})\s*x-tar3d\b/]);
  addNode("EOIR_HEL_MSU", [/\b(\d{1,2})\s*(?:x\s*)?(?:hel|msu|eo\/?ir)\b/]);
  addNode("ESM_RF_JAMMER", [/\b(\d{1,2})\s*(?:x\s*)?(?:esm|jammers?)\b/]);
  addNode("VLS_SKYKNIGHT", [/\b(\d{1,2})\s*(?:x\s*)?vls\b/, /\b(\d{1,2})\s*launchers?\b/]);
  addNode("CIWS_35MM_GUN", [/\b(\d{1,2})\s*(?:x\s*)?(?:ciws|35\s*mm)\b/]);
  addNode("C2_SKYMASTER", [/\b(\d{1,2})\s*(?:x\s*)?(?:c2|skymaster)\b/]);

  const droneMatch = lower.match(/\b(\d{1,2})\s*(?:x\s*)?(?:drones?|uavs?)\b/);
  const civilMatch = lower.match(/\b(\d{1,2})\s*(?:x\s*)?(?:civil\s+(?:aircraft|flights?)|airliners?)\b/);
  const avianMatch = lower.match(/\b(\d{1,2})\s*(?:x\s*)?(?:birds?|avian\s+tracks?)\b/);
  if (droneMatch) aircraftCounts.push({ kind: "DRONE", count: Number(droneMatch[1]) });
  if (civilMatch) aircraftCounts.push({ kind: "CIVIL", count: Number(civilMatch[1]) });
  if (avianMatch) aircraftCounts.push({ kind: "AVIAN", count: Number(avianMatch[1]) });

  const fogMatch = lower.match(/fog[^0-9]*(\d{1,3})\s*%?/);
  const windMatch = lower.match(/wind[^0-9]*(\d{1,2})\s*(?:m\/s|mps)?/);
  const fogDensity = fogMatch ? Math.min(1, Number(fogMatch[1]) / 100) : null;
  const windSpeedMps = windMatch ? Math.min(40, Number(windMatch[1])) : null;
  const hasAction = nodeCounts.length > 0 || aircraftCounts.length > 0 || fogDensity !== null || windSpeedMps !== null;

  const parsed = RawScenarioEditSchema.safeParse({
    nodeCounts,
    aircraftCounts,
    fogDensity,
    windSpeedMps,
    rationale: hasAction
      ? `RULE-BASED scenario edit: ${[
          ...nodeCounts.map((item) => `${item.count} ${item.kind}`),
          ...aircraftCounts.map((item) => `${item.count} ${item.kind}`),
          fogDensity === null ? "" : `fog ${Math.round(fogDensity * 100)}%`,
          windSpeedMps === null ? "" : `wind ${windSpeedMps} m/s`,
        ].filter(Boolean).join(" · ")}`
      : "Clarification required",
    clarification: hasAction ? undefined : "Specify a count (for example, 2 radars and 30 drones) or a supported environment value.",
  });
  if (parsed.success) return parsed.data;
  return RawScenarioEditSchema.parse({
    nodeCounts: [],
    aircraftCounts: [],
    rationale: "Clarification required",
    clarification: "Requested counts exceed the current simulation capacity (16 nodes, 64 aircraft).",
  });
}

const WHATIF_SYSTEM_PROMPT = `You control a simulated C-UAS scenario. Inspect the supplied current scene and call set_simulation_scene with only the requested changes. Counts are desired active totals for each type. Supported nodes: ${NODE_KINDS.join(", ")}. Supported aircraft: DRONE, AVIAN, CIVIL. If placement is omitted, leave nodePositions empty and use scenario-seeded defaults. Never invent simulation results. If the request is ambiguous or unsupported, return a clarification and empty edits. Do not modify effectors or real-world systems.`;

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsedInput = WhatIfRequestSchema.safeParse(body);
  if (!parsedInput.success) {
    return NextResponse.json({ error: parsedInput.error.flatten() }, { status: 400 });
  }

  const input = parsedInput.data;
  const fallback = parseScenarioEditFallback(input.prompt);
  const userPayload = {
    prompt: input.prompt,
    currentScene: input.currentScene ?? {
      simTimeSec: 0,
      seed: 104729,
      nodes: [],
      aircraft: [],
      fogDensity: input.currentFogDensity ?? 0.1,
      windSpeedMps: input.currentWindMps ?? 4,
      windDirDeg: 0,
    },
  };

  const geminiResult = await callGeminiFunction({
    systemPrompt: WHATIF_SYSTEM_PROMPT,
    userPayload,
    functionName: "set_simulation_scene",
    functionDescription: "Set desired totals and supported conditions for the current simulated scenario.",
    parametersJsonSchema: TOOL_PARAMETERS,
    schema: RawScenarioEditSchema,
    maxTokens: 700,
    timeoutMs: 2500,
  });

  const result = geminiResult.ok ? geminiResult.data : fallback;
  const aiSource: ScenarioEditPlan["aiSource"] = geminiResult.ok ? "gemini" : "deterministic-fallback";
  const modelUsed = geminiResult.ok ? geminiResult.model : "deterministic-count-parser";
  const promptLower = input.prompt.toLowerCase();
  const disabledNodes = NODE_KINDS.filter((kind) => {
    const label = kind.replaceAll("_", " ").toLowerCase();
    const mentioned = label.split(" ").some((word) => promptLower.includes(word));
    return mentioned && /\b(offline|destroyed|disabled|down|lost)\b/.test(promptLower);
  });
  const vlsAmmoMatch = promptLower.match(/\bvls\b[^\d]{0,24}(\d{1,2})\s*(?:ammo|rounds?)?/);

  const generatedAtIso = new Date().toISOString();
  const editPlan = ScenarioEditPlanSchema.parse({
    ...result,
    aiSource,
    modelUsed,
    generatedAtIso,
  });

  return NextResponse.json({
    ...editPlan,
    // Keep the original What-If response fields available for existing clients.
    scenarioPrompt: input.prompt,
    disabledNodes,
    fogOverride: editPlan.fogDensity,
    windSpeedOverrideMps: editPlan.windSpeedMps,
    vlsAmmoOverride: vlsAmmoMatch ? Math.min(12, Number(vlsAmmoMatch[1])) : null,
    roeHouseWeight: 1,
  });
}
