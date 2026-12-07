"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CircularAnalysis } from "@/lib/server/circular";
import type { Issue } from "@/lib/review";
import type { ProductDecision, Slab } from "@/lib/types";
import { BASES, BENEFIT_TYPES, MEASURES } from "@/lib/types";
import { BASIS_LABEL, describeScope, takeFromSecond, type FieldCheck, type RuleDraft } from "@/lib/rule";
import { describeSlab } from "@/lib/engine";
import { formatDate, formatRupees } from "@/lib/normalize";
import { quoteRange, segments, type Mark } from "@/lib/highlight";
import { Alert, Badge, Button, Card, Check, Chip, ToneIcon, cx, smallInputClass } from "./kit";
import { Cost } from "./Cost";

const BENEFIT_LABEL: Record<Slab["benefitType"], string> = {
  percent: "% of value",
  per_unit: "Rs per unit",
  per_case: "Rs per case",
  free_units: "free units",
  flat: "flat Rs",
};
const MEASURE_LABEL: Record<string, string> = { units: "units", cases: "cases", value: "rupees before GST" };

export function StepReview(props: {
  pdfUrl?: string | null;
  analysis: CircularAnalysis;
  draft: RuleDraft;
  onDraft: (d: RuleDraft) => void;
  issues: Issue[];
  resolved: Record<string, string>;
  onResolve: (id: string, value: string | null) => void;
  decisions: ProductDecision[];
  lineCounts: Map<string, number>;
  disagree: Set<string>;
  needsCases: boolean;
  onToggleProduct: (key: string, included: boolean) => void;
  onCaseSize: (key: string, size: number | null) => void;
  blockReason: string | null;
  onApprove: () => void;
}) {
  const { analysis, draft, onDraft, issues, resolved, onResolve } = props;
  const [active, setActive] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const checks = useMemo(() => new Map<string, FieldCheck>(analysis.quoteChecks.map((c) => [c.field, c])), [analysis]);
  const open = issues.filter((i) => !resolved[i.id]).length;

  return (
    <>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
        <SourcePanel analysis={analysis} active={active} pdfUrl={props.pdfUrl ?? null} />

        <div className="space-y-6">
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-2xl font-semibold tracking-[-0.03em]">{draft.title || "The rule"}</h2>
                <p className="mt-1 text-[15px] text-ink-2">{[draft.schemeCode, draft.brand].filter(Boolean).join(" · ") || "Scheme rule"}</p>
              </div>
              <Button kind={editing ? "dark" : "secondary"} size="sm" onClick={() => setEditing((e) => !e)}>
                {editing ? "Done editing" : "Edit rule"}
              </Button>
            </div>
            <div className="mt-4">
              {open > 0 ? (
                <Alert tone="warning" title={`${open} thing${open === 1 ? "" : "s"} for you to check`}>
                  Nothing is calculated until each one is settled below.
                </Alert>
              ) : (
                <Alert tone="positive" title="Every rule is quoted from the circular and both readings agree">
                  Click any rule to see the sentence it comes from.
                </Alert>
              )}
            </div>

            <div className="mt-4">
              <Row id="validFrom" label="Scheme period" check={checks.get("validFrom")} check2={checks.get("validTo")} active={active} onActive={setActive}>
                {editing ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <input type="date" className={cx(smallInputClass, "w-[160px]")} value={draft.validFrom ?? ""} onChange={(e) => onDraft({ ...draft, validFrom: e.target.value || null })} aria-label="Start date" />
                    <span className="text-ink-2">to</span>
                    <input type="date" className={cx(smallInputClass, "w-[160px]")} value={draft.validTo ?? ""} onChange={(e) => onDraft({ ...draft, validTo: e.target.value || null })} aria-label="End date" />
                  </span>
                ) : draft.validFrom && draft.validTo ? (
                  `${formatDate(draft.validFrom)} to ${formatDate(draft.validTo)}`
                ) : (
                  <Missing />
                )}
              </Row>
              <Row id="channels" label="Outlets" check={checks.get("channels")} active={active} onActive={setActive}>
                {editing ? (
                  <input className={cx(smallInputClass, "w-full")} value={draft.channels.join(", ")} placeholder="All outlets" onChange={(e) => onDraft({ ...draft, channels: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} />
                ) : draft.channels.length ? (
                  `${draft.channels.join(", ")} only`
                ) : (
                  "All outlets"
                )}
              </Row>
              <Row id="products" label="Products" check={checks.get("products")} active={active} onActive={setActive}>
                {describeScope(draft.products)}
              </Row>
              <Row id="basis" label="Slab is counted per" check={checks.get("basis")} active={active} onActive={setActive}>
                {editing ? (
                  <select className={cx(smallInputClass, "w-full")} value={draft.basis} onChange={(e) => onDraft({ ...draft, basis: e.target.value as RuleDraft["basis"] })}>
                    {BASES.map((b) => (
                      <option key={b} value={b}>
                        {BASIS_LABEL[b]}
                      </option>
                    ))}
                  </select>
                ) : (
                  BASIS_LABEL[draft.basis]
                )}
              </Row>
              <Row id="measure" label="Slabs are measured in" check={checks.get("measure")} active={active} onActive={setActive}>
                {editing ? (
                  <select className={cx(smallInputClass, "w-full")} value={draft.measure} onChange={(e) => onDraft({ ...draft, measure: e.target.value as RuleDraft["measure"] })}>
                    {MEASURES.map((m) => (
                      <option key={m} value={m}>
                        {MEASURE_LABEL[m]}
                      </option>
                    ))}
                  </select>
                ) : (
                  MEASURE_LABEL[draft.measure]
                )}
              </Row>
              {draft.slabs.map((s, i) => (
                <Row key={i} id={`slab:${i}`} label={`Slab ${i + 1}`} check={checks.get(`slab:${i}`)} active={active} onActive={setActive}>
                  {editing ? <SlabEditor slab={s} onChange={(next) => onDraft({ ...draft, slabs: draft.slabs.map((x, j) => (j === i ? next : x)) })} /> : describeSlab(s, draft.measure)}
                </Row>
              ))}
              {draft.slabs.length === 0 && (
                <Row id="slabs" label="Slabs" active={active} onActive={setActive}>
                  <Missing text="No slabs found in the circular" />
                </Row>
              )}
              {draft.caseSizes.map((c, i) => (
                <Row key={i} id={`case:${i}`} label="Case size" check={checks.get(`case:${i}`)} active={active} onActive={setActive}>
                  {c.product}: {c.units} units
                </Row>
              ))}
              <Row id="capPerRetailer" label="Cap per retailer" check={checks.get("capPerRetailer")} active={active} onActive={setActive}>
                {editing ? (
                  <input type="number" className={cx(smallInputClass, "w-36")} value={draft.capPerRetailer ?? ""} placeholder="No cap" onChange={(e) => onDraft({ ...draft, capPerRetailer: e.target.value === "" ? null : Number(e.target.value) })} />
                ) : draft.capPerRetailer !== null ? (
                  formatRupees(draft.capPerRetailer)
                ) : (
                  "No cap"
                )}
              </Row>
              <Row id="claimDeadline" label="Claim by" check={checks.get("claimDeadline")} active={active} onActive={setActive} last>
                {editing ? (
                  <input type="date" className={cx(smallInputClass, "w-[160px]")} value={draft.claimDeadline ?? ""} onChange={(e) => onDraft({ ...draft, claimDeadline: e.target.value || null })} />
                ) : draft.claimDeadline ? (
                  formatDate(draft.claimDeadline)
                ) : (
                  "Not stated"
                )}
              </Row>
            </div>
          </Card>

          {issues.length > 0 && (
            <Card>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-2xl font-semibold tracking-[-0.03em]">Check these</h2>
                <Chip tone={open ? "warning" : "positive"}>{open ? `${open} open` : "All settled"}</Chip>
              </div>
              <div className="mt-4 space-y-3">
                {issues.map((issue) => (
                  <IssueBlock
                    key={issue.id}
                    issue={issue}
                    value={resolved[issue.id] ?? null}
                    onChange={(v) => {
                      if (issue.kind === "disagreement" && issue.field && analysis.second && v === "second") onDraft(takeFromSecond(draft, issue.field, analysis.second));
                      onResolve(issue.id, v);
                    }}
                    onShow={issue.field ? () => setActive(issue.field!.startsWith("slab") || issue.field!.startsWith("case") ? issue.field! : issue.field === "validTo" ? "validFrom" : issue.field!) : undefined}
                  />
                ))}
              </div>
            </Card>
          )}

          <Products {...props} />

          {(analysis.examples.length > 0 || analysis.primary.conditions.length > 0) && (
            <Card>
              <h2 className="text-2xl font-semibold tracking-[-0.03em]">Also from the circular</h2>
              <div className="mt-3">
                {analysis.examples.map((e, i) => (
                  <div key={i} className="flex gap-3 border-b border-line py-3.5 last:border-b-0">
                    <ToneIcon tone={e.ok === true ? "positive" : e.ok === false ? "negative" : "neutral"} className={cx("mt-0.5 shrink-0", e.ok === true ? "text-pos" : e.ok === false ? "text-neg" : "text-ink-3")} />
                    <div className="text-[15px] leading-6">
                      <div className="font-semibold">{e.ok === true ? "The circular's own example comes out the same" : e.ok === false ? "The circular's own example does not come out the same" : "The circular's example cannot be recomputed"}</div>
                      <div className="text-ink-2">
                        Circular says {e.expected}
                        {e.computed !== null ? `, this rule gives ${e.computed}` : ""}. &ldquo;{e.quote}&rdquo;
                      </div>
                    </div>
                  </div>
                ))}
                {analysis.primary.conditions.length > 0 && (
                  <div className="py-3.5">
                    <div className="text-[15px] font-semibold">Send these with the claim</div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[15px] text-ink-2">
                      {analysis.primary.conditions.map((c, i) => (
                        <li key={i}>{c.text}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </Card>
          )}
          <div className="px-2">
            <Cost usage={analysis.usage} label="AI cost of reading this circular" />
          </div>
        </div>
      </div>

      <div className="sticky bottom-4 z-20 mt-8">
        <div className="flex flex-col items-stretch gap-3 rounded-[28px] bg-forest p-3 shadow-[0_10px_30px_rgba(14,15,12,0.3)] sm:flex-row sm:items-center sm:justify-between sm:pl-6">
          <span className="px-3 pt-1 text-sm font-semibold text-on-forest sm:px-0 sm:pt-0 sm:text-[15px]">{props.blockReason ?? "Everything is settled. Approve the rule to work out the claim."}</span>
          <Button disabled={!!props.blockReason} onClick={props.onApprove} className="shrink-0">
            Approve and work out the claim
          </Button>
        </div>
      </div>
    </>
  );
}

function Missing({ text = "Not stated in the circular" }: { text?: string }) {
  return <span className="text-warn">{text}</span>;
}

function Row({
  id,
  label,
  check,
  check2,
  active,
  onActive,
  children,
  last,
}: {
  id: string;
  label: string;
  check?: FieldCheck;
  check2?: FieldCheck;
  active: string | null;
  onActive: (id: string | null) => void;
  children: ReactNode;
  last?: boolean;
}) {
  const statuses = [check?.status, check2?.status].filter(Boolean);
  const status = statuses.includes("quote_not_found") ? "quote_not_found" : statuses.includes("no_quote") ? "no_quote" : statuses.length ? "ok" : null;
  const isActive = active === id;
  return (
    <div className={cx(!last && "border-b border-line")}>
    <div
      role="button"
      tabIndex={0}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("input,select,button,textarea")) return;
        onActive(isActive ? null : id);
      }}
      onKeyDown={(e) => e.key === "Enter" && onActive(isActive ? null : id)}
      className={cx("-mx-3 my-1 cursor-pointer rounded-2xl px-3 py-2.5 transition-colors", isActive ? "bg-lime-soft" : "hover:bg-canvas")}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="text-sm text-ink-2">{label}</div>
          <div className="mt-0.5 text-base font-semibold text-ink">{children}</div>
        </div>
        {status && (
          <span className={cx("mt-1 flex shrink-0 items-center gap-1.5 text-[13px] font-semibold", status === "ok" ? "text-pos" : status === "no_quote" ? "text-warn" : "text-neg")}>
            <ToneIcon tone={status === "ok" ? "positive" : status === "no_quote" ? "warning" : "negative"} className="h-4 w-4" />
            {status === "ok" ? (check?.page ? `Quoted, p. ${check.page}` : "Quoted") : status === "no_quote" ? "No source" : "Not in circular"}
          </span>
        )}
      </div>
    </div>
    </div>
  );
}

function SlabEditor({ slab, onChange }: { slab: Slab; onChange: (s: Slab) => void }) {
  return (
    <span className="flex flex-wrap items-center gap-2 font-normal">
      <input type="number" className={cx(smallInputClass, "w-24")} value={slab.min} onChange={(e) => onChange({ ...slab, min: Number(e.target.value) })} aria-label="From" />
      <span className="text-ink-2">to</span>
      <input type="number" className={cx(smallInputClass, "w-24")} value={slab.max ?? ""} placeholder="no limit" onChange={(e) => onChange({ ...slab, max: e.target.value === "" ? null : Number(e.target.value) })} aria-label="To" />
      <input type="number" className={cx(smallInputClass, "w-20")} value={slab.benefitValue} onChange={(e) => onChange({ ...slab, benefitValue: Number(e.target.value) })} aria-label="Benefit" />
      <select className={smallInputClass} value={slab.benefitType} onChange={(e) => onChange({ ...slab, benefitType: e.target.value as Slab["benefitType"] })}>
        {BENEFIT_TYPES.map((b) => (
          <option key={b} value={b}>
            {BENEFIT_LABEL[b]}
          </option>
        ))}
      </select>
      {slab.benefitType === "free_units" && (
        <>
          <span className="text-ink-2">per</span>
          <input type="number" className={cx(smallInputClass, "w-20")} value={slab.perEvery ?? ""} onChange={(e) => onChange({ ...slab, perEvery: e.target.value === "" ? null : Number(e.target.value) })} aria-label="Per every" />
        </>
      )}
    </span>
  );
}

function IssueBlock({ issue, value, onChange, onShow }: { issue: Issue; value: string | null; onChange: (v: string | null) => void; onShow?: () => void }) {
  const done = value !== null;
  return (
    <div className={cx("rounded-3xl p-4 transition-colors sm:p-5", done ? "bg-canvas" : "bg-warn-bg")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-base font-semibold text-ink">{issue.title}</div>
          <div className="mt-1 text-[15px] leading-6 text-ink-2">{issue.detail}</div>
        </div>
        {done && <Chip tone="positive">Settled</Chip>}
      </div>
      {issue.kind === "disagreement" && issue.options ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {(["primary", "second"] as const).map((k) => (
            <label
              key={k}
              className={cx(
                "flex cursor-pointer items-start gap-3 rounded-2xl bg-white p-3.5 transition-shadow",
                value === k ? "shadow-[inset_0_0_0_2px_#163300]" : "shadow-[inset_0_0_0_1px_#c9cec4] hover:shadow-[inset_0_0_0_1px_#163300]",
              )}
            >
              <input type="radio" className="mt-1 h-4 w-4 accent-[#163300]" name={issue.id} checked={value === k} onChange={() => onChange(k)} />
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold text-ink-2">{k === "primary" ? "First reading (larger model)" : "Second reading (smaller model)"}</span>
                <span className="block text-[15px] font-semibold text-ink">{issue.options![k]}</span>
              </span>
            </label>
          ))}
        </div>
      ) : (
        <div className="mt-3">
          <Check
            checked={done}
            onChange={(v) => onChange(v ? "checked" : null)}
            label={
              issue.kind === "question"
                ? "Answered. The rule is set correctly"
                : issue.kind === "unsupported"
                  ? "Understood. Leave this part out"
                  : issue.kind === "rejected"
                    ? "Understood. It is not used unless I enter it"
                    : "Checked against the circular"
            }
          />
        </div>
      )}
      {onShow && (
        <button type="button" onClick={onShow} className="mt-3 text-sm font-semibold text-forest underline underline-offset-4">
          Show it in the circular
        </button>
      )}
    </div>
  );
}

const PAGE_LINE = /(=== Page \d+ ===)/;

/** Source text with each page marker shown as a page heading (and a link into the PDF when we have it). */
function withPageHeadings(text: string, pdfUrl: string | null) {
  const parts = text.split(PAGE_LINE);
  return parts.map((part, i) => {
    const m = part.match(/^=== Page (\d+) ===$/);
    if (!m) {
      // The heading is a block of its own, so the line breaks around a marker would show as blank lines.
      let t = part;
      if (i > 0 && PAGE_LINE.test(parts[i - 1])) t = t.replace(/^\n/, "");
      if (i < parts.length - 1 && PAGE_LINE.test(parts[i + 1])) t = t.replace(/\n+$/, "");
      return t;
    }
    return (
      <span key={`pg${i}`} className="mb-1 mt-3 flex items-center justify-between border-b border-line pb-1 font-sans text-[13px] font-semibold text-ink-2 first:mt-0">
        <span>Page {m[1]}</span>
        {pdfUrl && (
          <a href={`${pdfUrl}#page=${m[1]}`} target="_blank" rel="noreferrer" className="text-forest underline underline-offset-2">
            Open this page of the PDF
          </a>
        )}
      </span>
    );
  });
}

function SourcePanel({ analysis, active, pdfUrl }: { analysis: CircularAnalysis; active: string | null; pdfUrl: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  const { pieces, found } = useMemo(() => {
    const marks: Mark[] = [];
    for (const c of analysis.quoteChecks) {
      if (c.status !== "ok") continue;
      const r = quoteRange(c.quote, analysis.source.text);
      if (!r) continue;
      // Start and end dates usually share one sentence: show both under the period row.
      marks.push({ id: c.field === "validTo" ? "validFrom" : c.field, start: r[0], end: r[1] });
    }
    return { pieces: segments(analysis.source.text, marks), found: marks.length };
  }, [analysis]);

  useEffect(() => {
    if (!active || !box.current) return;
    const el = box.current.querySelector<HTMLElement>(`[data-marks~="${CSS.escape(active)}"]`);
    if (!el) return;
    box.current.scrollTo({ top: Math.max(0, el.offsetTop - box.current.clientHeight / 3), behavior: "smooth" });
    // On narrow screens the circular sits above the rules, out of sight: bring it into view as well.
    const r = box.current.getBoundingClientRect();
    if (r.bottom < 120 || r.top > window.innerHeight - 120) box.current.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [active]);

  const kind = analysis.source.kind;
  return (
    <Card className="lg:sticky lg:top-6">
      <div className="flex items-center gap-3">
        <Badge>{kind === "pdf" ? "PDF" : kind === "image" ? "IMG" : "TXT"}</Badge>
        <div className="min-w-0">
          <div className="truncate text-base font-semibold">{analysis.source.name}</div>
          <div className="text-sm text-ink-2">
            {analysis.scheme
              ? kind === "pdf"
                ? `${analysis.scheme.firstPage === analysis.scheme.lastPage ? `Page ${analysis.scheme.firstPage}` : `Pages ${analysis.scheme.firstPage} to ${analysis.scheme.lastPage}`} only, ${analysis.source.transcribed ? "read from the page images" : "text taken from the PDF"}`
                : `Read for "${analysis.scheme.title}" only${analysis.source.transcribed ? ". Image, transcribed by AI. Check it against the original." : ""}`
              : analysis.source.transcribed
                ? "Image, transcribed by AI. Check it against the original."
                : kind === "pdf"
                  ? "Text taken from the PDF"
                  : "As written"}
          </div>
        </div>
      </div>
      <div ref={box} className="relative mt-5 max-h-[70vh] overflow-auto whitespace-pre-wrap break-words rounded-3xl bg-canvas p-5 text-[15px] leading-7 text-ink sm:p-6">
        {pieces.map((p, i) =>
          p.ids.length ? (
            <mark key={i} data-marks={p.ids.join(" ")} className={cx("rounded-[4px] px-0.5 text-ink transition-colors", active && p.ids.includes(active) ? "bg-lime shadow-[0_0_0_2px_#9fe870]" : "bg-lime-soft")}>
              {withPageHeadings(p.text, pdfUrl)}
            </mark>
          ) : (
            <span key={i}>{withPageHeadings(p.text, pdfUrl)}</span>
          ),
        )}
      </div>
      <p className="mt-3 text-sm text-ink-3">
        <span className="mr-1.5 inline-block h-3 w-3 rounded-[3px] bg-lime-soft align-[-1px]" /> {found} passage{found === 1 ? "" : "s"} the rule relies on. Click a rule to find its passage.
      </p>
    </Card>
  );
}

function Products({
  decisions,
  lineCounts,
  disagree,
  needsCases,
  onToggleProduct,
  onCaseSize,
}: {
  decisions: ProductDecision[];
  lineCounts: Map<string, number>;
  disagree: Set<string>;
  needsCases: boolean;
  onToggleProduct: (key: string, included: boolean) => void;
  onCaseSize: (key: string, size: number | null) => void;
}) {
  const [all, setAll] = useState(false);
  const included = decisions.filter((d) => d.included).length;
  const sorted = [...decisions].sort((a, b) => Number(b.included) - Number(a.included) || a.name.localeCompare(b.name));
  const shown = all ? sorted : sorted.filter((d) => d.included || disagree.has(d.key) || d.why.startsWith("Excluded"));
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-[-0.03em]">Products in your register</h2>
          <p className="mt-1 text-[15px] text-ink-2">
            {included} of {decisions.length} are in this scheme. Tick or untick to correct.
          </p>
        </div>
        {shown.length < decisions.length || all ? (
          <Button kind="tertiary" size="sm" onClick={() => setAll((v) => !v)}>
            {all ? "Show only relevant" : `Show all ${decisions.length}`}
          </Button>
        ) : null}
      </div>
      <div className="mt-3">
        {shown.map((d) => {
          const missing = needsCases && d.included && !d.caseSize;
          const tone = disagree.has(d.key) ? "warning" : d.why.startsWith("Excluded") || d.why === "Removed by you" ? "negative" : d.included ? "positive" : "neutral";
          return (
            <div key={d.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line py-3.5 last:border-b-0">
              <Check checked={d.included} onChange={(v) => onToggleProduct(d.key, v)} />
              <div className="min-w-0 flex-1">
                <div className={cx("text-base font-semibold", d.included ? "text-ink" : "text-ink-2")}>{d.name}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-ink-3">
                  {d.code && <span>{d.code}</span>}
                  <span>{lineCounts.get(d.key) ?? 0} lines</span>
                  <Chip tone={tone}>{disagree.has(d.key) ? "Readings disagree" : d.why}</Chip>
                </div>
              </div>
              {d.included && (needsCases || d.caseSize) && (
                <label className="flex items-center gap-2 text-sm text-ink-2">
                  Units per case
                  <input
                    type="number"
                    min={1}
                    className={cx(smallInputClass, "w-20", missing && "shadow-[inset_0_0_0_2px_#a8200d]")}
                    value={d.caseSize ?? ""}
                    placeholder={missing ? "needed" : ""}
                    onChange={(e) => onCaseSize(d.key, e.target.value === "" ? null : Math.max(1, Number(e.target.value)))}
                  />
                </label>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
