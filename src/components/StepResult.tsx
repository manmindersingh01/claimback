"use client";

import { useMemo, useState } from "react";
import type { ApprovedRule, ClaimResult, CompareResult, SchemeReading, Verdict } from "@/lib/types";
import { describeSlab, lineKey } from "@/lib/engine";
import { formatPaise, formatQty } from "@/lib/normalize";
import { coverNote, downloadClaimFile, verdictLabel } from "@/lib/client/exportClaim";
import type { Usage } from "@/lib/server/llm";
import { Alert, Button, Card, Chip, Segmented, cx } from "./kit";
import { Cost } from "./Cost";

const VERDICT_TONE: Record<Verdict, "positive" | "negative" | "warning" | "neutral"> = {
  ok: "neutral",
  under: "positive",
  missed: "positive",
  over: "negative",
  not_eligible: "negative",
  duplicate: "negative",
  not_in_register: "warning",
};

type Tab = "check" | "claim" | "skipped";

export function StepResult({
  rule,
  result,
  compare,
  reading,
  usage,
  onChangeRule,
}: {
  rule: ApprovedRule;
  result: ClaimResult;
  compare: CompareResult | null;
  reading: SchemeReading;
  usage: Usage[];
  onChangeRule: () => void;
}) {
  const [tab, setTab] = useState<Tab>(compare ? "check" : "claim");
  const [filter, setFilter] = useState<"action" | "all">("action");
  const [copied, setCopied] = useState(false);
  const earning = result.groups.filter((g) => g.benefitPaise > 0);
  const unit = rule.basis === "retailer_period" ? "retailers" : rule.basis === "invoice" ? "invoices" : "invoice lines";
  const included = useMemo(() => new Set(rule.products.filter((p) => p.included).map((p) => p.key)), [rule]);
  const skipped = useMemo(() => {
    const byReason = new Map<string, number[]>();
    for (const l of result.lines) {
      if (l.eligible || !included.has(lineKey(l.line))) continue;
      const reason = (l.reason ?? "Not counted").replace(/^Billed [^,]+, (before|after)/, "Billed $1").replace(/^Sold to a .+? outlet/, "Sold to an outlet the scheme does not cover");
      byReason.set(reason, [...(byReason.get(reason) ?? []), l.line.row]);
    }
    return { byReason: [...byReason.entries()].sort((a, b) => b[1].length - a[1].length), below: result.groups.filter((g) => g.benefitPaise === 0) };
  }, [result, included]);
  const skippedCount = skipped.byReason.reduce((a, [, r]) => a + r.length, 0) + skipped.below.length;

  if (result.blockers.length)
    return (
      <Card>
        <Alert tone="negative" title="The claim cannot be worked out yet">
          <ul className="list-disc pl-5">
            {result.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </Alert>
        <div className="mt-5">
          <Button kind="secondary" onClick={onChangeRule}>
            Back to the rule
          </Button>
        </div>
      </Card>
    );

  const count = (v: Verdict[]) => compare?.rows.filter((r) => v.includes(r.verdict)).length ?? 0;
  const actionRows = compare?.rows.filter((r) => r.verdict !== "ok") ?? [];
  const rows = filter === "action" ? actionRows : (compare?.rows ?? []);

  return (
    <div className="space-y-6">
      <Card>
        {compare ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="You claimed" value={formatPaise(compare.claimedPaise)} note={`${compare.rows.reduce((a, r) => a + r.claimRows.length, 0)} rows in your claim sheet`} />
            <Stat tone="positive" label="Missed, still owed to you" value={formatPaise(compare.missedPaise)} note={`${count(["missed", "under"])} ${unit} under-claimed or not claimed`} />
            <Stat tone="negative" label="At risk, the company will reject" value={formatPaise(compare.atRiskPaise)} note={`${count(["over", "not_eligible", "duplicate", "not_in_register"])} rows claim more than allowed`} />
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Stat label="Register lines checked" value={formatQty(result.lines.length)} note="every row of the sales register" />
            <Stat label="Scheme lines not counted" value={formatQty(skippedCount)} note="see why in the last tab" />
          </div>
        )}
        {result.warnings.map((w) => (
          <div key={w} className="mt-4">
            <Alert tone="warning">{w}</Alert>
          </div>
        ))}
        <div className="mt-6 flex flex-wrap gap-3">
          <Button onClick={() => downloadClaimFile(rule, result, compare, reading)}>Download the claim file</Button>
          <Button
            kind="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(coverNote(rule, result, reading));
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? "Cover note copied" : "Copy the cover note"}
          </Button>
          <Button kind="tertiary" onClick={onChangeRule}>
            Change the rule
          </Button>
        </div>
      </Card>

      <Card>
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            ...(compare ? [{ value: "check" as Tab, label: <>Your claim, checked <Count n={actionRows.length} /></> }] : []),
            { value: "claim", label: <>Correct claim <Count n={earning.length} /></> },
            { value: "skipped", label: <>Not counted <Count n={skippedCount} /></> },
          ]}
        />

        {tab === "check" && compare && (
          <div className="mt-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[15px] text-ink-2">
                {actionRows.length === 0 ? "Every claimed row matches the scheme." : `${actionRows.length} of ${compare.rows.length} need action before you file.`}
              </p>
              <div className="flex gap-2">
                {(["action", "all"] as const).map((f) => (
                  <button key={f} type="button" onClick={() => setFilter(f)} className={cx("h-8 rounded-full px-3.5 text-sm font-semibold", filter === f ? "bg-forest text-lime" : "bg-canvas text-forest hover:bg-line")}>
                    {f === "action" ? "Needs action" : "All rows"}
                  </button>
                ))}
              </div>
            </div>
            <Table
              head={[rule.basis === "retailer_period" ? "Retailer" : "Invoice", "Result", "Claimed", "Scheme gives", "Difference"]}
              align={["left", "left", "right", "right", "right"]}
              rows={rows.map((r) => ({
                key: r.key,
                cells: [
                  <div key="a">
                    <div className="font-semibold">{r.label}</div>
                    {r.retailer && rule.basis !== "retailer_period" && <div className="text-sm text-ink-3">{r.retailer}</div>}
                  </div>,
                  <Chip key="b" tone={VERDICT_TONE[r.verdict]}>
                    {verdictLabel(r.verdict)}
                  </Chip>,
                  r.claimedPaise === null ? <span key="c" className="text-ink-3">Not claimed</span> : formatPaise(r.claimedPaise),
                  formatPaise(r.computedPaise),
                  <span key="e" className={cx("font-semibold", r.differencePaise > 100 && "text-pos", r.differencePaise < -100 && "text-neg")}>
                    {r.differencePaise > 0 ? "+" : ""}
                    {formatPaise(r.differencePaise)}
                  </span>,
                ],
                detail: r.reason,
              }))}
              empty="Nothing needs action."
            />
          </div>
        )}

        {tab === "claim" && (
          <div className="mt-6">
            <Table
              head={[rule.basis === "retailer_period" ? "Retailer" : "Invoice", "Slab", "Claim"]}
              align={["left", "left", "right"]}
              rows={earning.map((g) => ({
                key: g.key,
                cells: [
                  <div key="a">
                    <div className="font-semibold">{rule.basis === "retailer_period" ? g.retailer : g.label}</div>
                    {rule.basis !== "retailer_period" && <div className="text-sm text-ink-3">{g.retailer}</div>}
                  </div>,
                  <span key="b" className="text-ink-2">
                    {g.slabIndex !== null ? describeSlab(rule.slabs[g.slabIndex], rule.measure) : ""}
                  </span>,
                  <span key="c" className="font-semibold">
                    {formatPaise(g.benefitPaise)}
                  </span>,
                ],
                detail: g.explanation,
              }))}
              empty={`No ${unit} earn this scheme.`}
            />
          </div>
        )}

        {tab === "skipped" && (
          <div className="mt-6 space-y-3">
            {skippedCount === 0 && <p className="text-[15px] text-ink-2">Every line of a scheme product counted.</p>}
            {skipped.byReason.map(([reason, rowsList]) => (
              <details key={reason} className="group rounded-3xl bg-canvas px-5 py-4">
                <summary className="cursor-pointer list-none text-[15px]">
                  <span className="font-semibold">
                    {rowsList.length} line{rowsList.length === 1 ? "" : "s"}
                  </span>
                  <span className="text-ink-2">: {reason}</span>
                </summary>
                <div className="mt-2 text-sm text-ink-3">Register rows {rowsList.join(", ")}</div>
              </details>
            ))}
            {skipped.below.length > 0 && (
              <details className="rounded-3xl bg-canvas px-5 py-4">
                <summary className="cursor-pointer list-none text-[15px]">
                  <span className="font-semibold">
                    {skipped.below.length} {unit}
                  </span>
                  <span className="text-ink-2">: did not reach a slab</span>
                </summary>
                <ul className="mt-2 space-y-1 text-sm text-ink-2">
                  {skipped.below.map((g) => (
                    <li key={g.key}>
                      <span className="font-semibold text-ink">{rule.basis === "retailer_period" ? g.retailer : g.label}</span>: {g.explanation}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        <p className="mt-6 text-sm text-ink-3">Worked out by plain code from the rule you approved, not by the AI. Value means taxable value before GST.</p>
      </Card>
      <div className="px-2">
        <Cost usage={usage} label="Total AI cost of this check" />
      </div>
    </div>
  );
}

function Stat({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "positive" | "negative" }) {
  return (
    <div className={cx("rounded-3xl p-5", tone === "positive" ? "bg-pos-bg" : tone === "negative" ? "bg-neg-bg" : "bg-canvas")}>
      <div className={cx("text-sm font-semibold", tone === "positive" ? "text-pos" : tone === "negative" ? "text-neg" : "text-ink-2")}>{label}</div>
      <div className={cx("mt-1 text-[28px] font-semibold tabular-nums tracking-[-0.03em]", tone === "positive" ? "text-pos" : tone === "negative" ? "text-neg" : "text-ink")}>{value}</div>
      <div className="mt-1 text-sm text-ink-2">{note}</div>
    </div>
  );
}

function Count({ n }: { n: number }) {
  return <span className="rounded-full bg-white/20 px-1.5 text-[13px] tabular-nums">{n}</span>;
}

function Table({
  head,
  align,
  rows,
  empty,
}: {
  head: string[];
  align: ("left" | "right")[];
  rows: { key: string; cells: React.ReactNode[]; detail: string }[];
  empty: string;
}) {
  const cols = head.length;
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-[15px]">
        <thead>
          <tr className="border-b border-line text-left text-sm text-ink-2">
            {head.map((h, i) => (
              <th key={h} className={cx("pb-3 pr-4 font-semibold last:pr-0", align[i] === "right" && "text-right")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-line align-top last:border-b-0">
              {r.cells.map((c, i) => (
                <td key={i} className={cx("py-4 pr-4 last:pr-0", align[i] === "right" && "text-right tabular-nums")}>
                  {c}
                  {i === 0 && <div className="mt-1.5 max-w-[520px] text-[13px] leading-5 text-ink-3">{r.detail}</div>}
                </td>
              ))}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={cols} className="py-6 text-ink-2">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
