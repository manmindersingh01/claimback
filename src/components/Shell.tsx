"use client";

import type { ReactNode } from "react";
import { Button, Display, cx } from "./kit";

export type StepId = "circular" | "register" | "claim" | "review" | "result";

export const STEPS: { id: StepId; label: string }[] = [
  { id: "circular", label: "Circular" },
  { id: "register", label: "Sales register" },
  { id: "claim", label: "Filed claim" },
  { id: "review", label: "Check the rule" },
  { id: "result", label: "Result" },
];

export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-lime text-forest" aria-hidden>
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none">
          <path d="M7 6h10M7 10h10M13 10c0 3-2.5 4.5-6 4.5L14 20" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="font-display text-[26px] font-black lowercase leading-none tracking-[-0.01em] text-lime [font-stretch:86%]">claimback</span>
    </span>
  );
}

export function Shell({
  step,
  completed,
  reachable,
  onStep,
  onSample,
  sampleBusy,
  title,
  subtitle,
  wide,
  children,
  below,
}: {
  step: StepId;
  completed: Set<StepId>;
  reachable: Set<StepId>;
  onStep: (s: StepId) => void;
  onSample: () => void;
  sampleBusy: boolean;
  title: ReactNode;
  subtitle?: ReactNode;
  wide?: boolean;
  children: ReactNode;
  below?: ReactNode;
}) {
  const index = STEPS.findIndex((s) => s.id === step);
  return (
    <div className="min-h-screen bg-white font-body text-ink tracking-[-0.006em]">
      <div className="bg-forest pb-28 sm:pb-32">
        <nav className="mx-auto flex h-[72px] max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Logo />
          <Button size="sm" onClick={onSample} busy={sampleBusy} className="whitespace-nowrap">
            <span className="sm:hidden">Try a sample</span>
            <span className="hidden sm:inline">Try with sample data</span>
          </Button>
        </nav>
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Stepper index={index} completed={completed} reachable={reachable} onStep={onStep} />
          <Display className={cx("mx-auto mt-10 text-center text-lime sm:mt-14", wide ? "max-w-4xl" : "max-w-3xl", "text-[42px] sm:text-[64px]")}>{title}</Display>
          {subtitle && <p className="mx-auto mt-5 max-w-2xl text-center text-[17px] leading-7 text-on-forest sm:text-lg">{subtitle}</p>}
        </div>
      </div>
      <main className="-mt-20 px-4 pb-20 sm:-mt-20 sm:px-6">
        <div className={cx("mx-auto", wide ? "max-w-6xl" : "max-w-[680px]")}>{children}</div>
        {below}
      </main>
      <footer className="mx-auto max-w-6xl px-4 pb-10 text-center text-sm text-ink-3 sm:px-6">
        The AI only reads words, and every rule it reads is cited. Every rupee is worked out by plain code from the rule you approve. The built-in samples are made up.
      </footer>
    </div>
  );
}

function Stepper({ index, completed, reachable, onStep }: { index: number; completed: Set<StepId>; reachable: Set<StepId>; onStep: (s: StepId) => void }) {
  return (
    <>
      <ol className="hidden items-center gap-2 sm:flex">
        {STEPS.map((s, i) => {
          const current = i === index;
          const done = !current && completed.has(s.id);
          const can = reachable.has(s.id) && !current;
          return (
            <li key={s.id} className="flex flex-1 items-center gap-2 last:flex-none">
              <button
                type="button"
                disabled={!can}
                onClick={() => onStep(s.id)}
                className={cx("flex items-center gap-2.5 rounded-full py-1 pr-2 text-[15px] font-semibold transition-opacity", can && "hover:opacity-80", !can && !current && "cursor-default")}
                aria-current={current ? "step" : undefined}
              >
                <span
                  className={cx(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold",
                    done && "bg-lime text-forest",
                    current && "bg-white text-forest",
                    !done && !current && "shadow-[inset_0_0_0_1.5px_#a8b4a0] text-on-forest-2",
                  )}
                >
                  {done ? (
                    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" aria-hidden>
                      <path d="M3.5 8.4l2.8 2.8L12.5 5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : (
                    i + 1
                  )}
                </span>
                <span className={cx("whitespace-nowrap", current ? "text-white" : done ? "text-lime" : "text-on-forest-2")}>{s.label}</span>
              </button>
              {i < STEPS.length - 1 && <span className={cx("h-px flex-1", completed.has(s.id) ? "bg-lime/70" : "bg-on-forest-2/35")} />}
            </li>
          );
        })}
      </ol>
      <div className="sm:hidden">
        <div className="flex items-center justify-between text-sm font-semibold">
          <span className="text-white">{STEPS[index].label}</span>
          <span className="text-on-forest-2">
            Step {index + 1} of {STEPS.length}
          </span>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-on-forest-2/30">
          <div className="h-full rounded-full bg-lime transition-all" style={{ width: `${((index + 1) / STEPS.length) * 100}%` }} />
        </div>
      </div>
    </>
  );
}
