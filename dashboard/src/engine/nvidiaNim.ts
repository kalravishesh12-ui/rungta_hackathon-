import type { z } from "zod";

export const NVIDIA_NIM_ENDPOINT =
  "https://integrate.api.nvidia.com/v1/chat/completions";
export const DEFAULT_NIM_MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b";

export interface NimJsonCallOptions<TSchema extends z.ZodTypeAny> {
  systemPrompt: string;
  userPayload: unknown;
  schema: TSchema;
  timeoutMs: number;
  maxTokens: number;
  temperature: number;
}

export type NimJsonResult<T> =
  | { ok: true; data: T; model: string }
  | { ok: false; reason: string; rateLimited: boolean };

function extractJsonContent(rawText: string): string {
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) return fenceMatch[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

/**
 * Shared server-side client for NVIDIA NIM OpenAI-compatible JSON completions.
 * Never throws; callers cleanly fall back to deterministic physics logic.
 */
export async function callNvidiaNemotronJson<TSchema extends z.ZodTypeAny>(
  options: NimJsonCallOptions<TSchema>
): Promise<NimJsonResult<z.infer<TSchema>>> {
  const nimKey = process.env.NVIDIA_NIM_API_KEY?.trim();
  if (!nimKey) {
    return {
      ok: false,
      reason: "NVIDIA_NIM_API_KEY not configured",
      rateLimited: false,
    };
  }

  const model = process.env.NVIDIA_NIM_MODEL?.trim() || DEFAULT_NIM_MODEL;

  try {
    const res = await fetch(NVIDIA_NIM_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${nimKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: options.temperature,
        max_tokens: options.maxTokens,
        chat_template_kwargs: { enable_thinking: false },
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: options.systemPrompt },
          { role: "user", content: JSON.stringify(options.userPayload) },
        ],
      }),
      signal: AbortSignal.timeout(options.timeoutMs),
    });

    if (!res.ok) {
      return {
        ok: false,
        reason:
          res.status === 429
            ? "NVIDIA NIM rate limit (429)"
            : `NVIDIA NIM HTTP ${res.status}`,
        rateLimited: res.status === 429,
      };
    }

    const body = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const rawContent = body.choices?.[0]?.message?.content;
    if (typeof rawContent !== "string" || !rawContent.trim()) {
      return {
        ok: false,
        reason: "NVIDIA NIM returned empty content",
        rateLimited: false,
      };
    }

    const parsedJson: unknown = JSON.parse(extractJsonContent(rawContent));
    const validated = options.schema.safeParse(parsedJson);
    if (!validated.success) {
      return {
        ok: false,
        reason: "NVIDIA NIM JSON failed schema validation",
        rateLimited: false,
      };
    }

    return { ok: true, data: validated.data, model };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "NVIDIA NIM request error";
    return { ok: false, reason: msg.slice(0, 90), rateLimited: false };
  }
}
