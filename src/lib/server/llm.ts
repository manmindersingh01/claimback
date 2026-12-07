import { z } from "zod";

/*
 * The only file that talks to a model. Calls go to OpenRouter (an OpenAI-compatible gateway) and
 * use DeepSeek models. Every call records tokens, the cost OpenRouter reports, and the time taken,
 * so the app shows what each check cost and the README numbers come from real runs.
 */

const env = (k: string, fallback: string) => process.env[k]?.trim() || fallback;

export const MODELS = {
  // Reads circulars: short documents where a mistake costs money, so the larger model.
  // Pinned snapshot; measured 2-6 s per circular with thinking off, and as accurate as with thinking on.
  reader: env("MODEL_READER", "deepseek/deepseek-v4-pro-0813"),
  // Independent second reading, compared field by field. A different model, so its mistakes differ.
  second: env("MODEL_SECOND", "deepseek/deepseek-v4.1-flash-1017"),
  // Works out which spreadsheet column is which.
  mapper: env("MODEL_MAPPER", "deepseek/deepseek-v4.1-flash-1017"),
  // Turns photos and screenshots of circulars into text. The DeepSeek model that accepts images.
  transcriber: env("MODEL_TRANSCRIBER", "deepseek/deepseek-v4.1-flash-1017"),
};

// US$ per million tokens from OpenRouter's catalogue on 7 Dec 2026. Only used if OpenRouter does not report the cost.
const PRICE_PER_MTOK: Record<string, { input: number; output: number }> = {
  "deepseek/deepseek-v4-pro-0813": { input: 0.217, output: 4.4 },
  "deepseek/deepseek-v4.1-flash-1017": { input: 0.02, output: 0.2 },
};

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";

// Each model call, retries included, must finish within this time. Two calls in a row (transcribe, then read)
// still end before the routes' maxDuration (120 s for circulars, 60 s for sheets), so the host never cuts a request off.
const CALL_BUDGET_MS = 50_000;

export interface Usage {
  step: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  usd: number;
  ms: number;
}

export class LlmError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

export type Part = { type: "text"; text: string } | { type: "image"; mediaType: string; base64: string };
type Content = string | Part[];

interface ChatResponse {
  model?: string;
  choices?: { finish_reason?: string; message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
  error?: { message?: string; code?: number | string };
}

function apiKey(): string {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key) throw new LlmError("No OpenRouter API key. Add OPENROUTER_API_KEY to .env.local (or the host's environment) and restart.", 500);
  return key;
}

function toMessages(system: string, content: Content) {
  const user =
    typeof content === "string"
      ? content
      : content.map((p) => (p.type === "text" ? { type: "text", text: p.text } : { type: "image_url", image_url: { url: `data:${p.mediaType};base64,${p.base64}` } }));
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const tooSlow = () => new LlmError("The AI service is too slow right now. Try again in a minute.", 504);

/** One HTTP call with retries for rate limits, server errors and dropped connections, all within the deadline. */
async function call(body: Record<string, unknown>, deadline: number): Promise<ChatResponse> {
  const key = apiKey();
  for (let attempt = 0; ; attempt++) {
    const left = deadline - Date.now();
    if (left < 2_000) throw tooSlow();
    let res: Response;
    try {
      res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "ClaimBack" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(left),
      });
    } catch {
      if (deadline - Date.now() < 2_000) throw tooSlow();
      if (attempt < 2 && deadline - Date.now() > 10_000) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      throw new LlmError("Could not reach the AI service. Check the network and try again.", 502);
    }
    const json = (await res.json().catch(() => ({}))) as ChatResponse;
    if (res.ok && !json.error) return json;
    const status = res.ok ? Number(json.error?.code) || 502 : res.status;
    if ((status === 429 || status >= 500) && attempt < 2 && deadline - Date.now() > 10_000) {
      await sleep(2000 * (attempt + 1));
      continue;
    }
    if (status === 401) throw new LlmError("The OpenRouter API key was rejected. Check OPENROUTER_API_KEY.", 500);
    if (status === 402) throw new LlmError("The OpenRouter account is out of credits.", 402);
    if (status === 429) throw new LlmError("The AI service is rate-limiting us. Try again in a minute.", 429);
    throw new LlmError(`The AI service returned an error (${status}): ${json.error?.message ?? "no details"}`, 502);
  }
}

function usageOf(step: string, model: string, r: ChatResponse, started: number): Usage {
  const input = r.usage?.prompt_tokens ?? 0;
  const output = r.usage?.completion_tokens ?? 0;
  const price = PRICE_PER_MTOK[model];
  const usd = typeof r.usage?.cost === "number" ? r.usage.cost : price ? (input * price.input + output * price.output) / 1_000_000 : 0;
  return { step, model, inputTokens: input, outputTokens: output, usd, ms: Date.now() - started };
}

const stripFences = (s: string) => s.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");

/** One request whose answer must match a Zod schema. Invalid answers are retried once, then refused. */
export async function structured<S extends z.ZodType>(opts: {
  step: string;
  model: string;
  system: string;
  content: Content;
  schema: S;
  /** "off" turns the model's thinking off; otherwise how hard it thinks before answering. */
  effort?: "off" | "low" | "medium" | "high";
  /** "schema": the host enforces the JSON schema. "json": plain JSON mode, schema given in the prompt, checked by Zod here. */
  format?: "schema" | "json";
  maxTokens?: number;
}): Promise<{ data: z.infer<S>; usage: Usage }> {
  const started = Date.now();
  const deadline = started + CALL_BUDGET_MS;
  const { $schema: _drop, ...schema } = z.toJSONSchema(opts.schema, { target: "draft-7" }) as Record<string, unknown>;
  void _drop;
  const format = opts.format ?? "schema";
  const system =
    format === "json"
      ? `${opts.system}\n\nAnswer with one JSON object and nothing else. It must match this JSON Schema exactly:\n${JSON.stringify(schema)}`
      : opts.system;
  const messages: unknown[] = toMessages(system, opts.content);
  const totals = { input: 0, output: 0, usd: 0 };
  let lastProblem = "";

  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await call({
      model: opts.model,
      messages,
      response_format: format === "schema" ? { type: "json_schema", json_schema: { name: "answer", strict: true, schema } } : { type: "json_object" },
      provider: { require_parameters: true }, // only route to hosts that support the requested format
      reasoning: opts.effort === "off" ? { enabled: false } : { effort: opts.effort ?? "medium", exclude: true },
      temperature: 0,
      seed: 7,
      max_tokens: opts.maxTokens ?? 8000,
      usage: { include: true },
    }, deadline);
    const u = usageOf(opts.step, opts.model, r, started);
    totals.input += u.inputTokens;
    totals.output += u.outputTokens;
    totals.usd += u.usd;
    const choice = r.choices?.[0];
    if (choice?.finish_reason === "content_filter") throw new LlmError("The AI declined to read this document.", 422);
    if (choice?.finish_reason === "length") throw new LlmError("The document is too long to read in one request.", 422);
    const text = stripFences(choice?.message?.content ?? "");
    let problem: string;
    try {
      const parsed = opts.schema.safeParse(JSON.parse(text));
      if (parsed.success)
        return {
          data: parsed.data,
          usage: { step: opts.step, model: opts.model, inputTokens: totals.input, outputTokens: totals.output, usd: totals.usd, ms: Date.now() - started },
        };
      problem = parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    } catch {
      problem = "the answer was not valid JSON";
    }
    lastProblem = problem.slice(0, 200);
    messages.push({ role: "assistant", content: text.slice(0, 4000) }, { role: "user", content: `That answer did not match the required format (${problem}). Answer again with JSON that matches the schema exactly.` });
  }
  throw new LlmError(`The AI's answer did not match the expected format twice (${lastProblem}). Try again.`, 502);
}

/** One request that returns plain text (used to transcribe photos, screenshots and PDF pages). */
export async function plainText(opts: { step: string; model: string; system: string; content: Content; effort?: "off" | "low" }): Promise<{ text: string; usage: Usage }> {
  const started = Date.now();
  const r = await call({
    model: opts.model,
    messages: toMessages(opts.system, opts.content),
    reasoning: opts.effort === "off" ? { enabled: false } : { effort: "low", exclude: true },
    temperature: 0,
    seed: 7,
    max_tokens: 8000,
    usage: { include: true },
  }, started + CALL_BUDGET_MS);
  const choice = r.choices?.[0];
  if (choice?.finish_reason === "content_filter") throw new LlmError("The AI declined to transcribe this document.", 422);
  return { text: (choice?.message?.content ?? "").trim(), usage: usageOf(opts.step, opts.model, r, started) };
}
