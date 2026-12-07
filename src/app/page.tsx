"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CircularAnalysis } from "@/lib/server/circular";
import type { DocumentAnalysis, Progress, SchemeEntry } from "@/lib/server/document";
import type { ClaimsSheet, SalesSheet } from "@/lib/server/sheet";
import type { ApprovedRule } from "@/lib/types";
import { approveRule, decideProducts, draftFromReading, listProducts, type RuleDraft } from "@/lib/rule";
import { issuesFor, missingCaseSizes, productDisagreement } from "@/lib/review";
import { checkClaims } from "@/lib/engine";
import { compareClaims } from "@/lib/compare";
import { formatPaise } from "@/lib/normalize";
import { ApiError, postForm, postJson, postStream, sampleFile, setPasscode } from "@/lib/client/api";
import { Shell, type StepId } from "@/components/Shell";
import { StepCircular, StepSheet, type Load } from "@/components/Steps";
import { StepReview } from "@/components/StepReview";
import { StepResult } from "@/components/StepResult";
import { Alert, Button, Card, inputClass } from "@/components/kit";
import sampleIndex from "../../public/samples/index.json";

type Sample = { id: string; file: string; label: string };

export default function Home() {
  // Optional samples that exist only on this machine (public/samples/local.json, not committed), such as a real circular.
  const [localSamples, setLocalSamples] = useState<Sample[]>([]);
  const samples = useMemo(() => ({ ...sampleIndex, circulars: [...localSamples, ...sampleIndex.circulars] }), [localSamples]);
  const [doc, setDoc] = useState<DocumentAnalysis | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/samples/local.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { circulars?: Sample[] } | null) => alive && j?.circulars && setLocalSamples(j.circulars))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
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

  function startRule(a: CircularAnalysis) {
    setResolved({});
    setOverrides({});
    setApprovedKey(null);
    setDraft(draftFromReading(a.primary));
    setCircular({ state: "done", data: a });
  }

  async function readCircular(input: File | string): Promise<CircularAnalysis | null> {
    const isPdf = typeof input !== "string" && (input.type === "application/pdf" || input.name.toLowerCase().endsWith(".pdf"));
    setDoc(null);
    setProgress(null);
    setPdfUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return isPdf ? URL.createObjectURL(input as File) : null;
    });
    if (isPdf) return readPdf(input as File);
    setCircular({ state: "busy", name: typeof input === "string" ? "the pasted text" : input.name });
    setResolved({});
    setOverrides({});
    setApprovedKey(null);
    const form = new FormData();
    if (typeof input === "string") form.append("text", input);
    else form.append("file", input);
    try {
      return await takeResult(await postForm<CircularAnalysis | DocumentAnalysis>("/api/circular", form));
    } catch (e) {
      fail(setCircular, () => readCircular(input))(e);
      return null;
    }
  }

  /** One circular goes straight to the rule; a circular with several schemes shows the list to pick from. */
  async function takeResult(result: CircularAnalysis | DocumentAnalysis): Promise<CircularAnalysis | null> {
    if (result.mode === "single") {
      startRule(result);
      return result;
    }
    setDoc(result);
    setCircular({ state: "idle" });
    const calculable = result.schemes.filter((s) => s.calculable);
    if (result.schemes.length === 1 && calculable.length === 1) return readScheme(calculable[0], result);
    return null;
  }

  /** PDFs go through the page-by-page reader: short text PDFs come back as one circular, long ones as a scheme list. */
  async function readPdf(file: File): Promise<CircularAnalysis | null> {
    setCircular({ state: "busy", name: file.name });
    setApprovedKey(null);
    const form = new FormData();
    form.append("file", file);
    try {
      const result = await postStream<CircularAnalysis | DocumentAnalysis, Progress>("/api/document", form, setProgress);
      setProgress(null);
      return await takeResult(result);
    } catch (e) {
      setProgress(null);
      fail(setCircular, () => readPdf(file))(e);
      return null;
    }
  }

  /** Reads one scheme of a circular from its own pages, telling the server where every other scheme on them starts. */
  async function readScheme(s: SchemeEntry, d: DocumentAnalysis | null = doc): Promise<CircularAnalysis | null> {
    if (!d) return null;
    setCircular({ state: "busy", name: s.title });
    try {
      const pages = d.pages.filter((p) => p.n >= s.firstPage && p.n <= s.lastPage).map((p) => ({ n: p.n, text: p.text, layerText: p.layerText }));
      const starts = d.schemes
        .filter((x) => x.firstPage <= s.lastPage && x.lastPage >= s.firstPage)
        .map((x) => ({ key: x.id, title: x.title.slice(0, 400), page: x.headingPage, lastPage: x.lastPage, quote: x.headingQuote.slice(0, 2000), ownBlock: x.ownBlock, summary: x.summary.slice(0, 1000) }));
      const a = await postJson<CircularAnalysis>("/api/scheme", {
        name: d.name,
        kind: d.kind,
        transcribed: d.pages.some((p) => p.transcribed),
        scheme: { id: s.id, title: s.title.slice(0, 400), firstPage: s.firstPage, lastPage: s.lastPage, summary: s.summary.slice(0, 1000) },
        starts,
        pages,
      });
      startRule(a);
      return a;
    } catch (e) {
      fail(setCircular, () => readScheme(s, d))(e);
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
      fromSample("circular", sampleIndex.circulars[0].file), // always the Winter Care demo, never a local extra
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
      subtitle: "Upload the company's scheme circular, of any length. Every rule must be cited to the exact words it came from; anything that cannot be cited is rejected.",
    },
    register: { title: "Now your sales", subtitle: "The item-wise sales register for the scheme period, exported from Tally or your billing software." },
    claim: { title: "What did you claim?", subtitle: "Optional. Add the claim sheet you prepared, and ClaimBack shows what you missed and what the company will reject." },
    review: {
      title: "Check the rule",
      subtitle: "Each rule shows the words and page it came from. Settle anything flagged, then approve. Nothing is calculated before that.",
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
          doc={doc}
          progress={progress}
          samples={samples.circulars}
          issues={issues.length}
          onFile={(f) => readCircular(f)}
          onText={(t) => readCircular(t)}
          onSample={(file) => fromSample("circular", file)}
          onPickScheme={(sch) => readScheme(sch)}
          onBackToSchemes={() => {
            setApprovedKey(null);
            setCircular({ state: "idle" });
          }}
          onContinue={() => go(salesSheet ? (claimsSheet ? "review" : "claim") : "register")}
          onReset={() => {
            setDoc(null);
            setCircular({ state: "idle" });
          }}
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
          pdfUrl={pdfUrl}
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
