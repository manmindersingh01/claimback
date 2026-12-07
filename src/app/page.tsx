"use client";

import { useMemo, useRef, useState } from "react";
import type { CircularAnalysis } from "@/lib/server/circular";
import type { ClaimsSheet, SalesSheet } from "@/lib/server/sheet";
import type { ApprovedRule } from "@/lib/types";
import { approveRule, decideProducts, draftFromReading, listProducts, type RuleDraft } from "@/lib/rule";
import { issuesFor, missingCaseSizes, productDisagreement } from "@/lib/review";
import { checkClaims } from "@/lib/engine";
import { compareClaims } from "@/lib/compare";
import { formatPaise } from "@/lib/normalize";
import { ApiError, postForm, sampleFile, setPasscode } from "@/lib/client/api";
import { Shell, type StepId } from "@/components/Shell";
import { StepCircular, StepSheet, type Load } from "@/components/Steps";
import { StepReview } from "@/components/StepReview";
import { StepResult } from "@/components/StepResult";
import { Alert, Button, Card, inputClass } from "@/components/kit";
import sampleIndex from "../../public/samples/index.json";

export default function Home() {
  const samples = sampleIndex;
  const [step, setStep] = useState<StepId>("circular");
  const [circular, setCircular] = useState<Load<CircularAnalysis>>({ state: "idle" });
  const [sales, setSales] = useState<Load<SalesSheet>>({ state: "idle" });
  const [claims, setClaims] = useState<Load<ClaimsSheet>>({ state: "idle" });
  const [draft, setDraft] = useState<RuleDraft | null>(null);
  const [resolved, setResolved] = useState<Record<string, string>>({});
  const [overrides, setOverrides] = useState<Record<string, { included?: boolean; caseSize?: number | null }>>({});
  const [approvedKey, setApprovedKey] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  // Requests refused for a missing passcode wait here and are all retried once it is entered.
  const [retries, setRetries] = useState<(() => void)[]>([]);
  const [passcodeTried, setPasscodeTried] = useState(false);
  const [passcode, setPasscodeInput] = useState("");
  const passcodeHit = useRef(false);

  const go = (s: StepId) => {
    setStep(s);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /* ---------- loading ---------- */

  function fail<T>(set: (l: Load<T>) => void, retry: () => void) {
    return (e: unknown) => {
      setDemo(false);
      if (e instanceof ApiError && e.needsPasscode) {
        passcodeHit.current = true;
        set({ state: "idle" });
        setRetries((r) => [...r, retry]);
        return;
      }
      set({ state: "error", message: e instanceof Error ? e.message : "Something went wrong." });
    };
  }

  async function readCircular(input: File | string): Promise<CircularAnalysis | null> {
    setCircular({ state: "busy", name: typeof input === "string" ? "the pasted text" : input.name });
    setResolved({});
    setOverrides({});
    setApprovedKey(null);
    const form = new FormData();
    if (typeof input === "string") form.append("text", input);
    else form.append("file", input);
    try {
      const a = await postForm<CircularAnalysis>("/api/circular", form);
      setDraft(draftFromReading(a.primary));
      setCircular({ state: "done", data: a });
      return a;
    } catch (e) {
      fail(setCircular, () => readCircular(input))(e);
      return null;
    }
  }

  async function readSheet(kind: "sales" | "claims", file: File): Promise<boolean> {
    const set = (kind === "sales" ? setSales : setClaims) as (l: Load<SalesSheet | ClaimsSheet>) => void;
    set({ state: "busy", name: file.name });
    if (kind === "sales") setOverrides({});
    setApprovedKey(null);
    const form = new FormData();
    form.append("file", file);
    form.append("kind", kind);
    try {
      set({ state: "done", data: await postForm<SalesSheet | ClaimsSheet>("/api/sheet", form) });
      return true;
    } catch (e) {
      fail(set, () => readSheet(kind, file))(e);
      return false;
    }
  }

  async function fromSample(which: "circular" | "sales" | "claims", file: string): Promise<boolean> {
    try {
      const f = await sampleFile(file);
      if (which === "circular") return !!(await readCircular(f))?.primary.isScheme;
      return await readSheet(which, f);
    } catch (e) {
      const set = (which === "circular" ? setCircular : which === "sales" ? setSales : setClaims) as (l: Load<never>) => void;
      set({ state: "error", message: e instanceof Error ? e.message : "Could not load the sample." });
      return false;
    }
  }

  async function startDemo() {
    passcodeHit.current = false;
    setDemo(true);
    go("circular");
    const [c, s, k] = await Promise.all([
      fromSample("circular", samples.circulars[0].file),
      fromSample("sales", samples.register),
      fromSample("claims", samples.claims),
    ]);
    setDemo(false);
    if (passcodeHit.current) {
      setRetries([startDemo]); // after the passcode, rerun the whole sample, not just one file
      return;
    }
    go(c && s && k ? "review" : !c ? "circular" : !s ? "register" : "claim");
  }

  /* ---------- derived state ---------- */

  const analysis = circular.state === "done" ? circular.data : null;
  const salesSheet = sales.state === "done" ? sales.data : null;
  const claimsSheet = claims.state === "done" ? claims.data : null;
  const isScheme = !!analysis?.primary.isScheme;

  const products = useMemo(() => (salesSheet ? listProducts(salesSheet.lines) : []), [salesSheet]);
  const lineCounts = useMemo(() => new Map(products.map((p) => [p.key, p.lines])), [products]);
  const decisions = useMemo(() => {
    if (!draft || !isScheme || products.length === 0) return null;
    return decideProducts(draft.products, draft.caseSizes, products).map((d) => {
      const o = overrides[d.key];
      if (!o) return d;
      return {
        ...d,
        included: o.included ?? d.included,
        caseSize: o.caseSize !== undefined ? o.caseSize : d.caseSize,
        why: o.included !== undefined && o.included !== d.included ? (o.included ? "Added by you" : "Removed by you") : d.why,
      };
    });
  }, [draft, isScheme, products, overrides]);

  const productDiff = useMemo(
    () => (analysis && isScheme && products.length ? productDisagreement(analysis.primary, analysis.second, products) : { issue: null, keys: new Set<string>() }),
    [analysis, isScheme, products],
  );
  const issues = useMemo(() => {
    if (!analysis) return [];
    const list = issuesFor(analysis);
    return productDiff.issue ? [...list, productDiff.issue] : list;
  }, [analysis, productDiff]);
  const openIssues = issues.filter((i) => !resolved[i.id]).length;
  const needsCases = !!draft && (draft.measure === "cases" || draft.slabs.some((s) => s.benefitType === "per_case"));
  const missingCases = draft && decisions ? missingCaseSizes(draft.measure, draft.slabs, decisions) : [];

  const candidate = useMemo(() => (draft && decisions ? approveRule(draft, decisions) : null), [draft, decisions]);
  const candidateKey = candidate && !("error" in candidate) ? JSON.stringify(candidate) : null;
  const approved: ApprovedRule | null = approvedKey && approvedKey === candidateKey ? (candidate as ApprovedRule) : null;

  const blockReason =
    openIssues > 0
      ? `Settle the ${openIssues} item${openIssues === 1 ? "" : "s"} under "Check these" first.`
      : decisions && !decisions.some((d) => d.included)
        ? "Tick at least one product."
        : missingCases.length
          ? `Enter units per case for ${missingCases.join(", ")}.`
          : candidate && "error" in candidate
            ? candidate.error
            : null;

  const result = useMemo(() => (approved && salesSheet ? checkClaims(approved, salesSheet.lines) : null), [approved, salesSheet]);
  const comparison = useMemo(() => (approved && result && claimsSheet ? compareClaims(result, approved, claimsSheet.claims) : null), [approved, result, claimsSheet]);

  const reachable = new Set<StepId>(["circular"]);
  if (isScheme) reachable.add("register");
  if (isScheme && salesSheet) {
    reachable.add("claim");
    reachable.add("review");
  }
  if (approved) reachable.add("result");
  const completed = new Set<StepId>();
  if (isScheme) completed.add("circular");
  if (salesSheet) completed.add("register");
  if (claimsSheet) completed.add("claim");
  if (approved) completed.add("review");


  const usage = [...(analysis?.usage ?? []), ...(salesSheet?.usage ?? []), ...(claimsSheet?.usage ?? [])];
  const earning = result?.groups.filter((g) => g.benefitPaise > 0).length ?? 0;
  const unit = approved?.basis === "retailer_period" ? "retailers" : approved?.basis === "invoice" ? "invoices" : "invoice lines";

  const heads: Record<StepId, { title: string; subtitle: string }> = {
    circular: {
      title: "Check the claim before you file it",
      subtitle: "Upload the company's scheme circular. Two AI models read it, and every rule they find has to quote the circular word for word.",
    },
    register: { title: "Now your sales", subtitle: "The item-wise sales register for the scheme period, exported from Tally or your billing software." },
    claim: { title: "What did you claim?", subtitle: "Optional. Add the claim sheet you prepared, and ClaimBack shows what you missed and what the company will reject." },
    review: {
      title: "Check the rule",
      subtitle: "Each rule is tied to the sentence it came from. Settle anything flagged, then approve. Nothing is calculated before that.",
    },
    result: {
      title: result ? formatPaise(result.totalPaise) : "Result",
      subtitle: approved ? `is what ${approved.title || "this scheme"} gives on ${earning} ${unit}.${comparison ? ` You claimed ${formatPaise(comparison.claimedPaise)}.` : ""}` : "",
    },
  };

  // If the inputs behind a later step are gone, show a step that still makes sense.
  let shown: StepId = step;
  if (shown === "result" && !approved) shown = isScheme && salesSheet ? "review" : "circular";
  if (shown === "review" && (!isScheme || !salesSheet)) shown = "circular";
  return (
    <Shell
      step={shown}
      completed={completed}
      reachable={reachable}
      onStep={go}
      onSample={startDemo}
      sampleBusy={demo}
      title={heads[shown].title}
      subtitle={heads[shown].subtitle}
      wide={shown === "review" || shown === "result"}
    >
      {retries.length > 0 && (
        <div className="mb-6">
          <Card>
            <Alert tone={passcodeTried ? "negative" : "info"} title={passcodeTried ? "That passcode was not accepted. Try again." : "This demo needs a passcode"} />
            <form
              className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                setPasscode(passcode.trim());
                setPasscodeTried(true);
                setPasscodeInput("");
                const pending = retries;
                setRetries([]);
                passcodeHit.current = false;
                pending.forEach((retry) => retry());
              }}
            >
              <input className={inputClass} type="password" value={passcode} onChange={(e) => setPasscodeInput(e.target.value)} placeholder="Passcode" autoFocus />
              <Button type="submit" disabled={!passcode.trim()}>
                Continue
              </Button>
            </form>
          </Card>
        </div>
      )}

      {shown === "circular" && (
        <StepCircular
          load={circular}
          samples={samples.circulars}
          issues={issues.length}
          onFile={(f) => readCircular(f)}
          onText={(t) => readCircular(t)}
          onSample={(file) => fromSample("circular", file)}
          onContinue={() => go(salesSheet ? (claimsSheet ? "review" : "claim") : "register")}
          onReset={() => setCircular({ state: "idle" })}
        />
      )}
      {shown === "register" && (
        <StepSheet
          kind="sales"
          load={sales}
          sampleFile={samples.register}
          onFile={(f) => readSheet("sales", f)}
          onSample={() => fromSample("sales", samples.register)}
          onContinue={() => go(claimsSheet ? "review" : "claim")}
          onReset={() => setSales({ state: "idle" })}
        />
      )}
      {shown === "claim" && (
        <StepSheet
          kind="claims"
          load={claims}
          sampleFile={samples.claims}
          onFile={(f) => readSheet("claims", f)}
          onSample={() => fromSample("claims", samples.claims)}
          onContinue={() => go("review")}
          onSkip={() => go("review")}
          onReset={() => setClaims({ state: "idle" })}
        />
      )}
      {shown === "review" && analysis && draft && decisions && (
        <StepReview
          analysis={analysis}
          draft={draft}
          onDraft={setDraft}
          issues={issues}
          resolved={resolved}
          onResolve={(id, v) =>
            setResolved((r) => {
              const next = { ...r };
              if (v === null) delete next[id];
              else next[id] = v;
              return next;
            })
          }
          decisions={decisions}
          lineCounts={lineCounts}
          disagree={productDiff.keys}
          needsCases={needsCases}
          onToggleProduct={(key, included) => setOverrides((o) => ({ ...o, [key]: { ...o[key], included } }))}
          onCaseSize={(key, caseSize) => setOverrides((o) => ({ ...o, [key]: { ...o[key], caseSize } }))}
          blockReason={blockReason}
          onApprove={() => {
            setApprovedKey(candidateKey);
            go("result");
          }}
        />
      )}
      {shown === "result" && approved && result && analysis && (
        <StepResult rule={approved} result={result} compare={comparison} reading={analysis.primary} usage={usage} onChangeRule={() => go("review")} />
      )}
    </Shell>
  );
}
