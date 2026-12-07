import { analyzeShort } from "@/lib/server/circular";
import { checkPasscode, errorResponse, fileFrom } from "@/lib/server/http";

export const maxDuration = 120;

export async function POST(req: Request) {
  const denied = checkPasscode(req);
  if (denied) return denied;
  try {
    const form = await req.formData();
    const file = await fileFrom(form, "file");
    const pasted = form.get("text");
    if (!file && (typeof pasted !== "string" || !pasted.trim()))
      return Response.json({ error: "Upload a circular or paste its text." }, { status: 400 });
    // One circular, or a list of schemes when the text holds several.
    const analysis = await analyzeShort(file ?? { pasted: String(pasted) });
    return Response.json(analysis);
  } catch (e) {
    return errorResponse(e);
  }
}
