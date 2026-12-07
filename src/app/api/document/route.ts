import { analyzeShort } from "@/lib/server/circular";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from "@/lib/limits";
import { analyzeDocument, needsPageReading, pdfLayers } from "@/lib/server/document";
import { LlmError } from "@/lib/server/llm";
import { checkPasscode, errorResponse, fileFrom } from "@/lib/server/http";

// Reading 50 to 100 pages takes a while; progress is streamed so the person sees each page being read.
export const maxDuration = 300;

/**
 * POST a PDF. Short PDFs with real text are read as one circular, or listed as schemes when they hold several.
 * Long or image-heavy PDFs are read page by page, split into schemes, and returned as a scheme list.
 * The answer is a stream of JSON lines: {"type":"progress",...} while working, then {"type":"done","data":...}
 * or {"type":"error","error":...}.
 */
export async function POST(req: Request) {
  const denied = checkPasscode(req);
  if (denied) return denied;
  let file: { name: string; type: string; bytes: Uint8Array } | null;
  try {
    file = await fileFrom(await req.formData(), "file");
    if (!file) return Response.json({ error: "Upload a PDF." }, { status: 400 });
    if (file.bytes.byteLength > MAX_UPLOAD_BYTES) throw new LlmError(`That file is larger than ${MAX_UPLOAD_MB} MB. Upload a smaller copy.`, 413);
  } catch (e) {
    return errorResponse(e);
  }
  const pdf = file;
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(o)}\n`));
      try {
        const layers = await pdfLayers(pdf.bytes);
        if (!needsPageReading(layers)) {
          send({ type: "done", data: await analyzeShort(pdf, layers) });
        } else {
          send({ type: "progress", stage: "pages", done: 0, total: layers.length });
          const doc = await analyzeDocument(pdf.name, pdf.bytes, (p) => send({ type: "progress", ...p }));
          send({ type: "done", data: doc });
        }
      } catch (e) {
        const message = e instanceof LlmError ? e.message : "Something went wrong on our side. Try again.";
        if (!(e instanceof LlmError)) console.error(e);
        send({ type: "error", error: message });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
