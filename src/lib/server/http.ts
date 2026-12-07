import { LlmError } from "./llm";

/*
 * Shared bits for the two API routes: an optional passcode (so a public demo link cannot burn the
 * API key) and turning errors into messages a user can act on.
 */

export function checkPasscode(req: Request): Response | null {
  const expected = process.env.DEMO_PASSCODE;
  if (!expected) return null;
  if (req.headers.get("x-demo-passcode") === expected) return null;
  return Response.json({ error: "This demo needs a passcode.", needsPasscode: true }, { status: 401 });
}

export async function fileFrom(form: FormData, field: string): Promise<{ name: string; type: string; bytes: Uint8Array } | null> {
  const f = form.get(field);
  if (!f || typeof f === "string") return null;
  return { name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) };
}

export function errorResponse(e: unknown): Response {
  if (e instanceof LlmError) return Response.json({ error: e.message }, { status: e.status });
  console.error(e);
  return Response.json({ error: "Something went wrong on our side. Try again." }, { status: 500 });
}
