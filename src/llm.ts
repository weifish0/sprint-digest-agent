import { z } from "zod";
import { DigestNarrative } from "./schema.js";
import { withRetry, HttpError } from "./http.js";

export interface LlmRequest {
  system: string;
  user: string;
}

/** The pipeline only depends on this interface, so tests inject a scripted fake. */
export interface LlmClient {
  readonly name: string;
  complete(req: LlmRequest): Promise<string>;
}

export class GeminiClient implements LlmClient {
  readonly name: string;
  constructor(
    private apiKey: string,
    private model = "gemini-3.8-flash",
  ) {
    this.name = `gemini:${model}`;
  }

  async complete({ system, user }: LlmRequest): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`;
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: "application/json",
        responseJsonSchema: z.toJSONSchema(DigestNarrative, { target: "draft-7" }),
      },
    };
    const res = await withRetry(() =>
      fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
        body: JSON.stringify(body),
      }),
    );
    const json = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
      promptFeedback?: { blockReason?: string };
    };
    const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    if (!text) {
      const reason = json.promptFeedback?.blockReason ?? json.candidates?.[0]?.finishReason ?? "empty response";
      throw new HttpError(200, `Gemini returned no text (${reason})`);
    }
    return text;
  }
}

export function geminiFromEnv(): GeminiClient {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set. Copy .env.example to .env or export it.");
  return new GeminiClient(key, process.env.GEMINI_MODEL || undefined);
}
