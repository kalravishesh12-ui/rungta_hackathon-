import { FunctionCallingConfigMode, GoogleGenAI } from "@google/genai";
import type { z } from "zod";

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export interface GeminiJsonCallOptions<TSchema extends z.ZodTypeAny> {
  systemPrompt: string;
  userPayload: unknown;
  schema: TSchema;
  timeoutMs: number;
  maxTokens: number;
  temperature: number;
}

export type GeminiJsonResult<T> =
  | { ok: true; data: T; model: string }
  | { ok: false; reason: string; rateLimited: boolean };

export interface GeminiFunctionCallOptions<TSchema extends z.ZodTypeAny> {
  systemPrompt: string;
  userPayload: unknown;
  functionName: string;
  functionDescription: string;
  parametersJsonSchema: unknown;
  schema: TSchema;
  timeoutMs: number;
  maxTokens: number;
}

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
 * Server-side Gemini API (@google/genai) structured JSON wrapper.
 * Never throws; callers fall back cleanly to NVIDIA NIM or deterministic rules.
 */
export async function callGeminiJson<TSchema extends z.ZodTypeAny>(
  options: GeminiJsonCallOptions<TSchema>
): Promise<GeminiJsonResult<z.infer<TSchema>>> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      reason: "GEMINI_API_KEY not configured",
      rateLimited: false,
    };
  }

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Gemini request timeout")), options.timeoutMs)
    );

    const response = await Promise.race([
      ai.models.generateContent({
        model,
        contents: JSON.stringify(options.userPayload),
        config: {
          systemInstruction: options.systemPrompt,
          responseMimeType: "application/json",
          temperature: options.temperature,
          maxOutputTokens: options.maxTokens,
        },
      }),
      timeoutPromise,
    ]);

    const rawText = response.text;
    if (typeof rawText !== "string" || !rawText.trim()) {
      return {
        ok: false,
        reason: "Gemini returned empty response",
        rateLimited: false,
      };
    }

    const parsedJson: unknown = JSON.parse(extractJsonContent(rawText));
    const validated = options.schema.safeParse(parsedJson);
    if (!validated.success) {
      return {
        ok: false,
        reason: "Gemini JSON failed schema validation",
        rateLimited: false,
      };
    }

    return { ok: true, data: validated.data, model };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gemini request error";
    const rateLimited = /429|quota|rate.?limit/i.test(msg);
    return {
      ok: false,
      reason: msg.slice(0, 90),
      rateLimited,
    };
  }
}

/** Request one typed Gemini function call; callers execute the validated result. */
export async function callGeminiFunction<TSchema extends z.ZodTypeAny>(
  options: GeminiFunctionCallOptions<TSchema>
): Promise<GeminiJsonResult<z.infer<TSchema>>> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, reason: "GEMINI_API_KEY not configured", rateLimited: false };
  }

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  try {
    const ai = new GoogleGenAI({ apiKey });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const response = await Promise.race([
      ai.models.generateContent({
        model,
        contents: JSON.stringify(options.userPayload),
        config: {
          systemInstruction: options.systemPrompt,
          maxOutputTokens: options.maxTokens,
          temperature: 0,
          tools: [
            {
              functionDeclarations: [
                {
                  name: options.functionName,
                  description: options.functionDescription,
                  parametersJsonSchema: options.parametersJsonSchema,
                },
              ],
            },
          ],
          toolConfig: {
            functionCallingConfig: {
              mode: FunctionCallingConfigMode.ANY,
              allowedFunctionNames: [options.functionName],
            },
          },
        },
      }),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Gemini request timeout")), options.timeoutMs);
      }),
    ]).finally(() => {
      if (timeout) clearTimeout(timeout);
    });

    const call = response.functionCalls?.find((candidate) => candidate.name === options.functionName);
    if (!call?.args) {
      return { ok: false, reason: "Gemini returned no scenario tool call", rateLimited: false };
    }
    const parsed = options.schema.safeParse(call.args);
    if (!parsed.success) {
      return { ok: false, reason: "Gemini tool arguments failed validation", rateLimited: false };
    }
    return { ok: true, data: parsed.data, model };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gemini function call error";
    return {
      ok: false,
      reason: msg.slice(0, 90),
      rateLimited: /429|quota|rate.?limit/i.test(msg),
    };
  }
}
