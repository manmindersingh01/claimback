"use client";

import type { Usage } from "@/lib/server/llm";

export const USD_TO_INR = 88; // rough rate, only for display

const NAMES: Record<string, string> = {
  "deepseek/deepseek-v4-pro-0813": "DeepSeek V4 Pro",
  "deepseek/deepseek-v4.1-flash-1017": "DeepSeek V4.1 Flash",
};
export const modelName = (id: string) => NAMES[id] ?? id;

export function Cost({ usage, label = "AI cost of this step" }: { usage: Usage[]; label?: string }) {
  if (usage.length === 0) return null;
  const usd = usage.reduce((a, u) => a + u.usd, 0);
  const secs = Math.max(...usage.map((u) => u.ms)) / 1000;
  return (
    <details className="group text-sm text-ink-3">
      <summary className="cursor-pointer list-none select-none hover:text-ink-2">
        {label}: <span className="font-semibold text-ink-2">Rs {(usd * USD_TO_INR).toFixed(2)}</span> (${usd.toFixed(4)}), {secs.toFixed(0)}s{" "}
        <span className="underline underline-offset-2 group-open:hidden">details</span>
      </summary>
      <ul className="mt-2 space-y-1 border-l-2 border-line pl-3">
        {usage.map((u, i) => (
          <li key={i} className="tabular-nums">
            {u.step}: {modelName(u.model)}, {u.inputTokens.toLocaleString("en-IN")} tokens in, {u.outputTokens.toLocaleString("en-IN")} out, ${u.usd.toFixed(4)}, {(u.ms / 1000).toFixed(1)}s
          </li>
        ))}
      </ul>
    </details>
  );
}
