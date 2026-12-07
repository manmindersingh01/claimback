"use client";

import { useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

/*
 * Small UI kit in the style of wise.com: forest green and lime, pill buttons, big rounded cards,
 * Inter for text and a heavy display face for headlines. Measured from wise.com, rebuilt from scratch.
 */

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

type ButtonKind = "primary" | "secondary" | "tertiary" | "dark";
export function Button({
  kind = "primary",
  size = "md",
  busy,
  block,
  className,
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: ButtonKind; size?: "sm" | "md"; busy?: boolean; block?: boolean }) {
  return (
    <button
      {...rest}
      disabled={disabled || busy}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-full font-semibold tracking-[-0.011em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest disabled:cursor-not-allowed",
        size === "md" ? "h-12 px-6 text-base" : "h-8 px-3.5 text-sm",
        block && "w-full",
        kind === "primary" && "bg-lime text-forest hover:bg-lime-hover disabled:bg-[#d8dbd5] disabled:text-ink-3",
        kind === "secondary" && "border border-forest bg-transparent text-forest hover:bg-forest/5 disabled:border-[#c5c9c2] disabled:text-ink-3",
        kind === "tertiary" && "text-forest underline decoration-1 underline-offset-4 hover:decoration-2 disabled:text-ink-3",
        kind === "dark" && "bg-forest text-lime hover:bg-forest-2",
        className,
      )}
    >
      {busy && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cx("inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent", className)} />;
}

export function Display({ children, className, as: Tag = "h1" }: { children: ReactNode; className?: string; as?: "h1" | "h2" | "div" }) {
  return <Tag className={cx("font-display font-black uppercase leading-[0.86] [font-stretch:86%]", className)}>{children}</Tag>;
}

type Tone = "positive" | "negative" | "warning" | "info" | "neutral";
const TONE: Record<Tone, string> = {
  positive: "bg-pos-bg text-pos",
  negative: "bg-neg-bg text-neg",
  warning: "bg-warn-bg text-warn",
  info: "bg-info-bg text-info",
  neutral: "bg-canvas text-ink-2",
};

export function Chip({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-0.5 text-[13px] font-semibold leading-5", TONE[tone], className)}>{children}</span>;
}

export function Alert({ tone, title, children, icon }: { tone: Tone; title?: ReactNode; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className={cx("flex gap-3 rounded-2xl px-4 py-4", TONE[tone])}>
      <span className="mt-0.5 shrink-0">{icon ?? <ToneIcon tone={tone} />}</span>
      <div className="min-w-0 text-[15px] leading-6">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={cx(title ? "mt-0.5" : null, "opacity-90")}>{children}</div>}
      </div>
    </div>
  );
}

export function ToneIcon({ tone, className }: { tone: Tone; className?: string }) {
  const c = cx("h-5 w-5", className);
  if (tone === "positive")
    return (
      <svg viewBox="0 0 20 20" className={c} fill="none" aria-hidden>
        <circle cx="10" cy="10" r="9" fill="currentColor" opacity=".15" />
        <path d="M6 10.4l2.6 2.6L14 7.6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  if (tone === "negative" || tone === "warning")
    return (
      <svg viewBox="0 0 20 20" className={c} fill="none" aria-hidden>
        <circle cx="10" cy="10" r="9" fill="currentColor" opacity=".15" />
        <path d="M10 5.5v5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <circle cx="10" cy="14.2" r="1.2" fill="currentColor" />
      </svg>
    );
  return (
    <svg viewBox="0 0 20 20" className={c} fill="none" aria-hidden>
      <circle cx="10" cy="10" r="9" fill="currentColor" opacity=".15" />
      <circle cx="10" cy="6" r="1.2" fill="currentColor" />
      <path d="M10 9v5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Round icon badge, as used in Wise list rows. */
export function Badge({ children, tone = "outline", size = 48 }: { children: ReactNode; tone?: "outline" | "lime" | "forest" | "neutral"; size?: number }) {
  return (
    <span
      style={{ width: size, height: size }}
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-full text-[13px] font-bold",
        tone === "outline" && "border border-line bg-white text-ink",
        tone === "lime" && "bg-lime text-forest",
        tone === "forest" && "bg-forest text-lime",
        tone === "neutral" && "bg-canvas text-ink-2",
      )}
    >
      {children}
    </span>
  );
}

export function ListRow({
  icon,
  title,
  subtitle,
  right,
  onClick,
  busy,
  active,
}: {
  icon: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  onClick?: () => void;
  busy?: boolean;
  active?: boolean;
}) {
  const body = (
    <>
      {icon}
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-base font-semibold text-ink">{title}</span>
        {subtitle && <span className="mt-0.5 block text-sm leading-5 text-ink-2">{subtitle}</span>}
      </span>
      {busy ? <Spinner className="text-forest" /> : right}
    </>
  );
  if (!onClick) return <div className="flex items-center gap-4 py-3.5">{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={cx("-mx-3 flex w-[calc(100%+1.5rem)] items-center gap-4 rounded-2xl px-3 py-3.5 transition-colors hover:bg-canvas focus-visible:outline-2 focus-visible:outline-forest", active && "bg-canvas")}
    >
      {body}
    </button>
  );
}

export function Chevron() {
  return (
    <svg viewBox="0 0 20 20" className="h-5 w-5 shrink-0 text-ink-3" fill="none" aria-hidden>
      <path d="M8 5l5 5-5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Upload({ accept, title, hint, onFile, busy }: { accept: string; title: string; hint: string; onFile: (f: File) => void; busy?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-busy={busy}
      onClick={() => !busy && input.current?.click()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !busy && input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f && !busy) onFile(f);
      }}
      className={cx(
        "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed px-6 py-9 text-center transition-colors focus-visible:outline-2 focus-visible:outline-forest",
        over ? "border-forest bg-lime-soft" : "border-[#c9cec4] bg-white hover:border-forest hover:bg-canvas/60",
        busy && "pointer-events-none opacity-60",
      )}
    >
      <input
        ref={input}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
      <Badge tone="lime" size={56}>
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" aria-hidden>
          <path d="M12 16V5m0 0l-4.5 4.5M12 5l4.5 4.5M5 19h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </Badge>
      <div>
        <div className="text-lg font-semibold text-ink">{title}</div>
        <div className="mt-1 text-sm text-ink-2">{hint}</div>
      </div>
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-[32px] bg-white p-6 shadow-[0_6px_20px_rgba(14,15,12,0.18)] sm:p-8", className)}>{children}</div>;
}

export function Divider({ label }: { label?: string }) {
  if (!label) return <hr className="my-6 border-line" />;
  return (
    <div className="my-6 flex items-center gap-3 text-sm font-semibold text-ink-3">
      <span className="h-px flex-1 bg-line" />
      {label}
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="inline-flex max-w-full overflow-x-auto rounded-full bg-canvas p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx(
            "flex h-10 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[15px] font-semibold transition-colors",
            value === o.value ? "bg-forest text-lime" : "text-forest hover:bg-white/70",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const inputClass =
  "h-12 w-full rounded-[10px] border-0 bg-white px-4 text-base font-semibold text-ink shadow-[inset_0_0_0_1px_#868685] outline-none transition-shadow placeholder:font-normal placeholder:text-ink-3 focus:shadow-[inset_0_0_0_2px_#163300]";
export const smallInputClass =
  "h-10 rounded-[10px] border-0 bg-white px-3 text-[15px] font-semibold text-ink shadow-[inset_0_0_0_1px_#868685] outline-none transition-shadow placeholder:font-normal placeholder:text-ink-3 focus:shadow-[inset_0_0_0_2px_#163300]";

export function Check({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cx("inline-flex cursor-pointer items-center gap-2.5 text-[15px] text-ink", disabled && "cursor-not-allowed opacity-60")}>
      <span className="relative inline-flex">
        <input type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span className="flex h-6 w-6 items-center justify-center rounded-md shadow-[inset_0_0_0_1.5px_#868685] transition-colors peer-checked:bg-forest peer-checked:shadow-none peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-forest">
          {checked && (
            <svg viewBox="0 0 16 16" className="h-4 w-4 text-lime" fill="none" aria-hidden>
              <path d="M3.5 8.4l2.8 2.8L12.5 5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </span>
      </span>
      {label}
    </label>
  );
}
