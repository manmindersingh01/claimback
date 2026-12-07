import { readClaimsSheet, readSalesSheet } from "@/lib/server/sheet";
import { checkPasscode, errorResponse, fileFrom } from "@/lib/server/http";

export const maxDuration = 60;

export async function POST(req: Request) {
  const denied = checkPasscode(req);
  if (denied) return denied;
  try {
    const form = await req.formData();
    const file = await fileFrom(form, "file");
    const kind = form.get("kind");
    if (!file) return Response.json({ error: "Upload a spreadsheet." }, { status: 400 });
    if (kind !== "sales" && kind !== "claims") return Response.json({ error: "Unknown sheet kind." }, { status: 400 });
    const sheet = kind === "sales" ? await readSalesSheet(file.bytes, file.name) : await readClaimsSheet(file.bytes, file.name);
    return Response.json(sheet);
  } catch (e) {
    return errorResponse(e);
  }
}
