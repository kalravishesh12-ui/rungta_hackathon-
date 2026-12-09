import { NextRequest, NextResponse } from "next/server";
import { classifyDoctrineDeterministic } from "@/engine/doctrineClassifier";
import {
  ClassifyRequestSchema,
  ClassifyResponseSchema,
  type RaidDoctrine,
} from "@/engine/schemas";

export async function POST(req: NextRequest) {
  const start = performance.now();
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = ClassifyRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const input = parsed.data;
  const cloudRunUrl = process.env.CLOUD_RUN_ML_URL?.trim();

  if (cloudRunUrl) {
    try {
      const base = cloudRunUrl.replace(/\/$/, "");
      const res = await fetch(`${base}/predict-intent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok) {
        const json = await res.json();
        const validated = ClassifyResponseSchema.safeParse({
          ...json,
          runtime: "cloudrun-onnxruntime",
          latencyMs: Math.round(performance.now() - start),
        });
        if (validated.success) {
          return NextResponse.json(validated.data);
        }
      }
    } catch {
      // Deterministic 12-feature TypeScript parity fallback
    }
  }

  const det = classifyDoctrineDeterministic(input);
  const response = ClassifyResponseSchema.parse({
    trackId: input.trackId,
    doctrine: det.doctrine as RaidDoctrine,
    confidence: det.confidence,
    probabilities: det.probabilities,
    runtime: "ts-onnx-weights-fallback",
    latencyMs: Math.round(performance.now() - start),
  });

  return NextResponse.json(response);
}
