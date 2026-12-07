"use client";

import { useState, type ReactNode } from "react";
import type { CircularAnalysis } from "@/lib/server/circular";
import type { DocumentAnalysis, Progress, SchemeEntry } from "@/lib/server/document";
import { pageRange } from "@/lib/cite";
import { MAX_UPLOAD_MB } from "@/lib/limits";
import type { ClaimsSheet, SalesSheet } from "@/lib/server/sheet";
import { Alert, Badge, Button, Card, Chevron, Divider, ListRow, Spinner, ToneIcon, Upload, cx } from "./kit";
import { Cost } from "./Cost";

export type Load<T> = { state: "idle" } | { state: "busy"; name: string } | { state: "done"; data: T } | { state: "error"; message: string };

export interface Sample {
  id: string;
  file: string;
  label: string;
}

const kindOf = (file: string) => (file.endsWith(".pdf") ? "PDF" : file.endsWith(".png") ? "IMG" : file.endsWith(".xlsx") ? "XLS" : "TXT");

function Working({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center py-8 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-lime-soft text-forest">
        <Spinner className="h-7 w-7 border-[3px]" />
      </span>
      <div className="mt-5 text-xl font-semibold tracking-[-0.02em] text-ink">Reading {name}</div>
      <p className="mt-2 max-w-md text-[15px] leading-6 text-ink-2">{children}</p>
    </div>
  );
}

function Fact({ label, value, tone = "plain" }: { label: string; value: ReactNode; tone?: "plain" | "good" | "warn" }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line py-3.5 last:border-b-0">
      <span className="text-[15px] text-ink-2">{label}</span>
      <span className={cx("text-right text-[15px] font-semibold", tone === "good" && "text-pos", tone === "warn" && "text-warn", tone === "plain" && "text-ink")}>{value}</span>
    </div>
  );
}

/* ---------------- Step 1: the circular ---------------- */

export function StepCircular({
  load,
  doc,
  progress,
  samples,
  issues,
  onFile,
  onText,
  onSample,
  onPickScheme,
  onBackToSchemes,
  onContinue,
  onReset,
}: {
  load: Load<CircularAnalysis>;
  doc: DocumentAnalysis | null;
  progress: Progress | null;
  samples: Sample[];
  issues: number;
  onFile: (f: File) => void;
  onText: (t: string) => void;
  onSample: (file: string) => void;
  onPickScheme: (s: SchemeEntry) => void;
  onBackToSchemes: () => void;
  onContinue: () => void;
  onReset: () => void;
}) {
  const [paste, setPaste] = useState(false);
  const [text, setText] = useState("");
  const [allSamples, setAllSamples] = useState(false);

  if (load.state === "busy")
    return (
      <Card>
        <Working name={load.name}>
          {progress ? (
            <>
              {progress.stage === "pages" ? `Reading page ${progress.done} of ${progress.total}. Every page is read as an image, so tables inside pictures are read too.` : `Finding the schemes: part ${progress.done} of ${progress.total}. Each scheme's heading must be found on the page it names.`}
              <span className="mx-auto mt-4 block h-1.5 w-64 overflow-hidden rounded-full bg-canvas">
                <span className="block h-full rounded-full bg-forest transition-all" style={{ width: `${Math.round((progress.stage === "pages" ? 0 : 80) + ((progress.stage === "pages" ? 80 : 20) * progress.done) / Math.max(1, progress.total))}%` }} />
              </span>
            </>
          ) : (
            "Two AI models read it separately. Then code checks that every rule they found is quoted word for word from the circular. This takes 5 to 30 seconds."
          )}
        </Working>
      </Card>
    );

  if (doc && load.state !== "done") return <SchemeList doc={doc} onPick={onPickScheme} onReset={onReset} error={load.state === "error" ? load.message : null} />;

  if (load.state === "done") {
    const a = load.data;
    const r = a.primary;
    if (!r.isScheme)
      return (
        <Card>
          <div className="flex items-start gap-4">
            <Badge tone="neutral" size={56}>
              {kindOf(a.source.name)}
            </Badge>
            <div className="min-w-0">
              <div className="text-xl font-semibold tracking-[-0.02em]">This is not a trade scheme</div>
              <p className="mt-1 text-[15px] leading-6 text-ink-2">{r.notSchemeReason}</p>
              <p className="mt-2 text-[15px] leading-6 text-ink-2">
                {a.second && !a.second.isScheme ? "Both readings agree, so there is nothing to claim." : "The second reading thought it might be a scheme. Check the document."}
              </p>
            </div>
          </div>
          <div className="mt-6">
            <Button kind="secondary" block onClick={onReset}>
              Try another circular
            </Button>
          </div>
          <div className="mt-5">
            <Cost usage={a.usage} />
          </div>
        </Card>
      );
    const money = a.quoteChecks.filter((q) => !["schemeCode", "claimDeadline"].includes(q.field));
    const quoted = money.filter((q) => q.status === "ok").length;
    return (
      <Card>
        <div className="flex items-start gap-4">
          {issues === 0 ? (
            <Badge tone="lime" size={56}>
              <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" aria-hidden>
                <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Badge>
          ) : (
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-warn-bg text-warn">
              <ToneIcon tone="warning" className="h-7 w-7" />
            </span>
          )}
          <div className="min-w-0">
            <div className="text-xl font-semibold tracking-[-0.02em]">{r.title || "Scheme read"}</div>
            <div className="mt-1 text-[15px] text-ink-2">{[r.schemeCode.value, r.brand.value, a.source.name, a.scheme && a.source.kind === "pdf" ? pageRange(a.scheme.firstPage, a.scheme.lastPage) : null].filter(Boolean).join(" · ")}</div>
          </div>
        </div>
        <div className="mt-6 rounded-3xl bg-canvas px-5 py-1">
          <Fact label="Rules cited word for word from the circular" value={`${quoted} of ${money.length}`} tone={quoted === money.length ? "good" : "warn"} />
          <Fact
            label="Second, independent reading"
            value={!a.second ? "Failed" : a.disagreements.length === 0 ? "Agrees on every rule" : `Differs on ${a.disagreements.length}`}
            tone={!a.second || a.disagreements.length ? "warn" : "good"}
          />
          <Fact label="Things for you to check" value={issues === 0 ? "None" : issues} tone={issues ? "warn" : "good"} />
          {a.source.transcribed && <Fact label="Source" value="Image, transcribed by AI" />}
        </div>
        <div className="mt-6 grid gap-3 sm:grid-cols-[1fr_auto]">
          <Button onClick={onContinue}>Continue</Button>
          <Button kind="secondary" onClick={doc ? onBackToSchemes : onReset}>
            {doc ? "Pick another scheme" : "Use a different circular"}
          </Button>
        </div>
        <div className="mt-5">
          <Cost usage={a.usage} />
        </div>
      </Card>
    );
  }

  const shown = allSamples ? samples : samples.slice(0, 3);
  return (
    <Card>
      {load.state === "error" && (
        <div className="mb-5">
          <Alert tone="negative" title="Could not read this circular">
            {load.message}
          </Alert>
        </div>
      )}
      {paste ? (
        <div>
          <label className="text-sm font-semibold text-ink" htmlFor="paste">
            Paste the circular or the WhatsApp message
          </label>
          <textarea
            id="paste"
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="mt-2 min-h-[180px] w-full rounded-[10px] border-0 bg-white p-4 text-base leading-7 text-ink shadow-[inset_0_0_0_1px_#868685] outline-none focus:shadow-[inset_0_0_0_2px_#163300]"
            placeholder="Scheme period, products, slabs..."
          />
          <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
            <Button disabled={!text.trim()} onClick={() => onText(text)}>
              Read this text
            </Button>
            <Button kind="secondary" onClick={() => setPaste(false)}>
              Upload a file instead
            </Button>
          </div>
        </div>
      ) : (
        <>
          <Upload accept=".pdf,.png,.jpg,.jpeg,.webp,.txt" title="Upload the scheme circular" hint={`PDF, a photo or screenshot, or a text file. Up to ${MAX_UPLOAD_MB} MB.`} onFile={onFile} />
          <div className="mt-4 text-center">
            <Button kind="tertiary" size="sm" onClick={() => setPaste(true)}>
              Or paste the text from WhatsApp or email
            </Button>
          </div>
        </>
      )}
      <Divider label="or try a sample circular" />
      <div>
        {shown.map((s) => (
          <ListRow key={s.id} onClick={() => onSample(s.file)} icon={<Badge>{kindOf(s.file)}</Badge>} title={s.label} right={<Chevron />} />
        ))}
      </div>
      {samples.length > 3 && (
        <div className="mt-2 text-center">
          <Button kind="tertiary" size="sm" onClick={() => setAllSamples((v) => !v)}>
            {allSamples ? "Show fewer samples" : `Show all ${samples.length} samples, including tricky ones`}
          </Button>
        </div>
      )}
    </Card>
  );
}

/* ---------------- Steps 2 and 3: spreadsheets ---------------- */

const FIELD_LABEL: Record<string, string> = {
  invoiceNo: "Invoice number",
  date: "Invoice date",
  retailer: "Retailer",
  retailerCode: "Retailer code",
  channel: "Outlet type",
  productCode: "Product code",
  productName: "Product",
  quantity: "Quantity",
  caseSize: "Case size",
  taxableValue: "Value before GST",
  rate: "Rate",
  amount: "Claim amount",
  product: "Product",
};

export function StepSheet({
  kind,
  load,
  sampleFile,
  onFile,
  onSample,
  onContinue,
  onSkip,
  onReset,
}: {
  kind: "sales" | "claims";
  load: Load<SalesSheet> | Load<ClaimsSheet>;
  sampleFile: string;
  onFile: (f: File) => void;
  onSample: () => void;
  onContinue: () => void;
  onSkip?: () => void;
  onReset: () => void;
}) {
  const noun = kind === "sales" ? "sales register" : "claim sheet";
  if (load.state === "busy")
    return (
      <Card>
        <Working name={load.name}>The AI looks only at the column headings to say which column is which. Code then reads every row itself, so no number passes through the AI.</Working>
      </Card>
    );

  if (load.state === "done") {
    const d = load.data;
    const count = d.kind === "sales" ? d.lines.length : d.claims.length;
    const skipped = d.skipped.filter((s) => s.reason !== "Total row");
    return (
      <Card>
        <div className="flex items-start gap-4">
          <Badge tone="lime" size={56}>
            XLS
          </Badge>
          <div className="min-w-0">
            <div className="text-xl font-semibold tracking-[-0.02em]">
              {count.toLocaleString("en-IN")} {kind === "sales" ? "invoice lines read" : "claim rows read"}
            </div>
            <div className="mt-1 text-[15px] text-ink-2">
              {d.fileName} · sheet &ldquo;{d.sheetName}&rdquo;
              {skipped.length > 0 && ` · ${skipped.length} row${skipped.length === 1 ? "" : "s"} skipped`}
            </div>
          </div>
        </div>
        <div className="mt-6 rounded-3xl bg-canvas px-5 py-1">
          {d.columns.map((c) => (
            <Fact key={c.field} label={FIELD_LABEL[c.field] ?? c.field} value={<span className="font-normal text-ink-2">column {c.column} &ldquo;<span className="font-semibold text-ink">{c.heading}</span>&rdquo;</span>} />
          ))}
        </div>
        {skipped.length > 0 && (
          <details className="mt-4 text-sm text-ink-2">
            <summary className="cursor-pointer font-semibold text-forest underline underline-offset-4">Rows that could not be read</summary>
            <ul className="mt-2 space-y-1 pl-1">
              {skipped.slice(0, 50).map((s) => (
                <li key={s.row}>
                  Row {s.row}: {s.reason}
                </li>
              ))}
            </ul>
          </details>
        )}
        <div className="mt-6 grid gap-3 sm:grid-cols-[1fr_auto]">
          <Button onClick={onContinue}>Continue</Button>
          <Button kind="secondary" onClick={onReset}>
            Use a different file
          </Button>
        </div>
        <div className="mt-5">
          <Cost usage={d.usage} />
        </div>
      </Card>
    );
  }

  return (
    <Card>
      {load.state === "error" && (
        <div className="mb-5">
          <Alert tone="negative" title={`Could not read this ${noun}`}>
            {load.message}
          </Alert>
        </div>
      )}
      <Upload accept=".xlsx,.xls,.csv,.ods" title={`Upload the ${noun}`} hint={kind === "sales" ? `Item-wise export from Tally or your billing software. Excel or CSV, up to ${MAX_UPLOAD_MB} MB.` : "Excel or CSV with the amount claimed per invoice or per retailer."} onFile={onFile} />
      <Divider label="or" />
      <ListRow onClick={onSample} icon={<Badge>XLS</Badge>} title={kind === "sales" ? "Use the sample sales register" : "Use the sample claim sheet"} subtitle={sampleFile} right={<Chevron />} />
      {onSkip && (
        <div className="mt-4 text-center">
          <Button kind="tertiary" size="sm" onClick={onSkip}>
            Skip this step, I have not filed a claim yet
          </Button>
        </div>
      )}
    </Card>
  );
}

/* ---------------- A circular with several schemes: the list to pick from ---------------- */

const KIND_LABEL: Record<SchemeEntry["kind"], string> = {
  percent: "Percentage",
  per_unit: "Rupees per unit",
  quantity_slab: "Quantity slabs",
  value_slab: "Value slabs",
  growth_slab: "Growth slabs",
  free_goods: "Free goods",
  gift_or_trip: "Gifts or trips",
  price_list: "Price list",
  other: "Other",
};

function SchemeList({ doc, onPick, onReset, error }: { doc: DocumentAnalysis; onPick: (s: SchemeEntry) => void; onReset: () => void; error: string | null }) {
  const [all, setAll] = useState(false);
  const calculable = doc.schemes.filter((s) => s.calculable);
  const shown = all ? doc.schemes : calculable;
  const images = doc.pages.filter((p) => p.transcribed && p.layerText.replace(/\s+/g, "").length < 200).length;
  const paged = doc.kind === "pdf" && doc.pageCount > 1;
  const copied = doc.pages.filter((p) => p.transcribed).length;
  const source =
    doc.kind === "pdf"
      ? `${doc.pageCount} page${doc.pageCount === 1 ? "" : "s"}, ${
          copied === 0 ? "text taken from the PDF" : `${copied === doc.pageCount ? "each" : `${copied}`} read from the page image${images ? ` (${images} with tables or text only in pictures)` : ""}`
        }`
      : doc.kind === "image"
        ? "Image, transcribed by AI"
        : "Pasted or text file";
  return (
    <Card>
      {error && (
        <div className="mb-5">
          <Alert tone="negative" title="Could not read that scheme">
            {error}
          </Alert>
        </div>
      )}
      <div className="flex items-start gap-4">
        <Badge tone="lime" size={56}>
          {doc.kind === "pdf" ? "PDF" : doc.kind === "image" ? "IMG" : "TXT"}
        </Badge>
        <div className="min-w-0">
          <div className="text-xl font-semibold tracking-[-0.02em]">
            {doc.schemes.length} schemes found{paged ? ` in ${doc.pageCount} pages` : " in this circular"}
          </div>
          <div className="mt-1 text-[15px] text-ink-2">{doc.name}</div>
        </div>
      </div>
      <div className="mt-6 rounded-3xl bg-canvas px-5 py-1">
        <Fact label={doc.kind === "pdf" ? "Pages read" : "Source"} value={source} />
        <Fact label={paged ? "Schemes whose heading was found on its page" : "Schemes whose heading was found in the circular"} value={doc.schemes.length} tone="good" />
        <Fact label={paged ? "Rejected: heading not on the page it named" : "Rejected: heading not in the circular"} value={doc.rejected.length} tone={doc.rejected.length ? "warn" : "good"} />
        <Fact label="Can be worked out from a sales register" value={calculable.length} />
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="text-base font-semibold">Pick the scheme to check</div>
        <Button kind="tertiary" size="sm" onClick={() => setAll((v) => !v)}>
          {all ? `Show only the ${calculable.length} that can be calculated` : `Show all ${doc.schemes.length}, including gifts and price lists`}
        </Button>
      </div>
      <div className="mt-2">
        {shown.length === 0 && (
          <p className="py-4 text-[15px] text-ink-2">None of these schemes can be worked out from a sales register. Show all to see what they are.</p>
        )}
        {shown.map((s, i) => (
          <ListRow
            key={s.id}
            onClick={s.calculable ? () => onPick(s) : undefined}
            icon={<Badge size={52}>{paged ? (s.firstPage === s.lastPage ? `p.${s.firstPage}` : `p.${s.firstPage}+`) : String(i + 1)}</Badge>}
            title={s.title}
            subtitle={
              <>
                <span className="font-semibold text-ink-2">{KIND_LABEL[s.kind]}</span> · {s.summary}
                {!s.calculable && <span className="ml-1 text-warn"> Not calculable from a sales register.</span>}
              </>
            }
            right={s.calculable ? <Chevron /> : undefined}
          />
        ))}
      </div>
      {doc.rejected.length > 0 && (
        <details className="mt-4 text-sm text-ink-2">
          <summary className="cursor-pointer font-semibold text-forest underline underline-offset-4">Rejected: {doc.rejected.length} possible schemes that could not be cited</summary>
          <ul className="mt-2 space-y-1 pl-1">
            {doc.rejected.map((r, i) => (
              <li key={i}>
                {r.title} ({r.pages}): {r.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-6">
        <Button kind="secondary" block onClick={onReset}>
          Use a different circular
        </Button>
      </div>
      <div className="mt-5">
        <Cost usage={doc.usage} label="AI cost of reading this document" />
      </div>
    </Card>
  );
}
