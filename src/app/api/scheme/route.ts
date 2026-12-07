import { z } from "zod";
import { analyzeScheme, MAX_TEXT_CHARS } from "@/lib/server/circular";
import { checkPasscode, errorResponse } from "@/lib/server/http";

export const maxDuration = 120;

const Body = z.object({
  name: z.string().max(300),
  kind: z.enum(["pdf", "image", "text"]).optional(),
  transcribed: z.boolean(),
  scheme: z.object({ id: z.string().max(20), title: z.string().max(400), firstPage: z.number().int().min(1), lastPage: z.number().int().min(1), summary: z.string().max(1_000).optional() }),
  // Every listed scheme whose pages overlap this one's, so each scheme's part of a shared page is known.
  starts: z
    .array(z.object({ key: z.string().max(20), title: z.string().max(400), page: z.number().int().min(1), lastPage: z.number().int().min(1), quote: z.string().max(2_000), ownBlock: z.boolean(), summary: z.string().max(1_000).optional() }))
    .max(200)
    .optional(),
  pages: z
    .array(z.object({ n: z.number().int().min(1), text: z.string().max(MAX_TEXT_CHARS), layerText: z.string().max(MAX_TEXT_CHARS).optional() }))
    .min(1)
    .max(120),
});

/** POST one scheme's pages (from a scheme list) to read that scheme's rules, with a page for every quote. */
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
