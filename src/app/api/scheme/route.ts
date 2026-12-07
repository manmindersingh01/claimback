import { z } from "zod";
import { analyzeScheme } from "@/lib/server/circular";
import { checkPasscode, errorResponse } from "@/lib/server/http";

export const maxDuration = 120;

const Body = z.object({
  name: z.string().max(300),
  transcribed: z.boolean(),
  scheme: z.object({ id: z.string().max(20), title: z.string().max(400), firstPage: z.number().int().min(1), lastPage: z.number().int().min(1) }),
  pages: z
    .array(z.object({ n: z.number().int().min(1), text: z.string().max(40_000), layerText: z.string().max(40_000).optional() }))
    .min(1)
    .max(12),
});

/** POST one scheme's pages (from /api/document) to read that scheme's rules, with a page for every quote. */
export async function POST(req: Request) {
  const denied = checkPasscode(req);
  if (denied) return denied;
  try {
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "That request was not understood." }, { status: 400 });
    return Response.json(await analyzeScheme(parsed.data));
  } catch (e) {
    return errorResponse(e);
  }
}
