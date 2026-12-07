# ClaimBack verification

Verified on Monday 7 December 2026, from 20:24 IST, on macOS with Node 22.16.0 and pnpm 12.8.1.
The dev server ran on port 3200 (`claimback-verify` in `.claude/launch.json`), in the built-in browser pane.
The main session was redesigning `src/app/page.tsx`, `layout.tsx`, `globals.css` and `src/components/` at the same time, so UI files were not edited here; UI problems are listed at the end.

## Status

`OPENROUTER_API_KEY` was not set: `.env.local` did not exist.
Every check that does not call a model was run.
Checks that need the model are marked **not run (no key)** below.

## 1. Setup as a stranger would

The repo was copied to a clean folder without `node_modules`, `.next`, `.env*`, `next-env.d.ts` and `tsconfig.tsbuildinfo`, then set up from scratch.

| Check | Result | Notes |
|---|---|---|
| `pnpm install --frozen-lockfile` | Pass | 377 packages, lockfile in sync. |
| `pnpm test` | Pass | 25 of 25 before this session; 27 of 27 after the two tests added here. |
| `pnpm exec tsc --noEmit` on a fresh clone | **Fail** | `src/app/layout.tsx(20,50): error TS2304: Cannot find name 'LayoutProps'.` See F1. |
| `pnpm exec tsc --noEmit` after `next build` or `next typegen` | Pass | |
| `pnpm lint` | Pass | No warnings. |
| `pnpm build` | Pass | Routes: `/` static, `/api/circular` and `/api/sheet` dynamic. |
| `pnpm fixtures` twice, byte-identical output | **Fail, fixed** | The five sample PDFs changed on every run. See F2. After the fix, two runs in the clean copy and two in the repo give identical SHA-256 for all 15 files. |

## 2. API key

| Check | Result |
|---|---|
| `.env.local` exists | No |
| `OPENROUTER_API_KEY` set | No |
| Message in the app with no key | Pass: "No OpenRouter API key. Add OPENROUTER_API_KEY to .env.local (or the host's environment) and restart." shown under both the circular and the register. |

## 3. Browser run

### 3a. Sample data (Winter Care)

Not run in the browser (no key).

The model-free half was checked with a script that builds each scheme's rule from the answer key, reads the sample register and the filed claim sheet with fixed column mappings, and runs the same engine, comparison and export code the app uses:

| Check | Result |
|---|---|
| s1 Winter Care total | Pass: Rs 42,029.51 (4,202,951 paise) on 50 earning invoices, equal to the key. |
| s2, s3, s4, s5, s5img totals | Pass: all equal to the key to the paisa. |
| Filed claim verdicts | Pass: 54 of 54 invoices get the expected verdict (39 ok, 5 missed, 3 under, 3 over, 3 not eligible, 1 duplicate, 1 not in register). |
| Claim file (.xlsx) built by `downloadClaimFile` | Pass: sheets Summary, Claim, Check vs filed claim, Scheme lines not counted; 50 claim rows summing to Rs 42,029.51; Summary amount 42029.51. |
| Cover note text | Pass: "claim of ₹42,029.51 ... covering 50 invoices to 27 retailers". |

### 3b. The 11 sample circulars

Not run (no key).

### 3c. Bad inputs

| Input | Result | Message shown |
|---|---|---|
| Sales register (.xlsx) uploaded as the circular | Pass | "Upload the circular as a PDF, an image (PNG or JPG), or a text file, or paste its text." |
| Circular (.pdf) uploaded as the register | Pass | "Upload the register as Excel (.xlsx or .xls) or CSV." |
| Empty .txt as the circular | Pass | "There is almost no readable text in this circular. Check the file or paste the text." |
| Whitespace-only .txt as the circular | Pass | Same message. |
| .docx as the circular | Pass | "Upload the circular as a PDF, an image (PNG or JPG), or a text file, or paste its text." |
| 4.5 MB file as the circular | Pass | "That file is larger than 4 MB. Upload a smaller copy." |
| 4.5 MB file as the register | Pass | "That file is larger than 4 MB. Upload a smaller export." |
| Damaged PDF as the circular | Pass | "This PDF could not be opened. It may be damaged or password-protected." |
| .txt as the claim sheet | **Fail, fixed** | Said "Upload the **register** as Excel"; now "Upload the claim sheet as Excel (.xlsx or .xls) or CSV." See F3. |
| Empty .csv as the register | **Fail, fixed** | Was sent to the model (a paid call on an empty file); now "The spreadsheet is empty." with no model call. See F4. |
| Random image as the circular | Not run (no key) | |
| Claim sheet uploaded as the register | Not run (no key) | |

### 3d. Approval, export, cover note

Not run in the browser (no key). The export and cover note code was checked by script, see 3a.

### 3e. Passcode

| Check | Result |
|---|---|
| `DEMO_PASSCODE` set in `.env.local`, server restarted, "Try it with sample data" | Pass: "This demo is protected with a passcode" prompt appears. |
| Wrong passcode | Partial: the request is refused (401), but the prompt just reappears with no "wrong passcode" message. UI issue U1. |
| Right passcode | Pass: the request reaches the server. But only the claim sheet was retried; see U2. |
| Passcode removed, server restarted | Pass: `/api/circular` answers without a passcode again. `.env.local` (created only for this test) was deleted. |

## 4. Eval

Not run (no key).

## Failures and reproduction steps

### F1. `tsc --noEmit` fails on a fresh clone

1. Clone the repo, `pnpm install`.
2. `pnpm exec tsc --noEmit` (or `pnpm typecheck`).
3. `error TS2304: Cannot find name 'LayoutProps'`.

`LayoutProps` is a global type that Next generates into `.next/types` during `next dev`, `next build` or `next typegen`; `next-env.d.ts` is gitignored.
Suggested fix (not applied, `package.json` was out of scope): `"typecheck": "next typegen && tsc --noEmit"`.

### F2. `pnpm fixtures` is not byte-identical (fixed)

1. `pnpm fixtures`, hash `public/samples/*`, `pnpm fixtures` again, hash again.
2. The five PDFs differ; everything else matches.

Cause: Chrome writes the print time into each PDF's `/CreationDate` and `/ModDate` (4 bytes differed in `s7-price-revision.pdf`).

### F3. Wrong word in the claim-sheet file-type message (fixed)

1. In section 3, upload a `.txt` file as the claim sheet.
2. The message says "Upload the register as Excel (.xlsx or .xls) or CSV."

### F4. An empty spreadsheet costs a model call (fixed)

1. Upload an empty `.csv` as the register.
2. SheetJS returns one blank row, so the `raw.length === 0` check passed and the file was sent to the column mapper.

## Changes made

| File | Change | Why |
|---|---|---|
| `scripts/make-fixtures.ts` | After Chrome prints each PDF, `/CreationDate` and `/ModDate` are pinned to `D:20261101000000` (same length, so byte offsets stay valid). | F2. |
| `public/samples/*.pdf` (5 files) | Regenerated with the fixed script. Only the two date fields changed; text extracts the same. | So the repo matches what the generator now produces. |
| `src/lib/server/sheet.ts` | `readWorkbook` takes which sheet is being read ("register" or "claim sheet") for its message; the empty check now treats a sheet of blank rows as empty. | F3, F4. |
| `src/lib/server/sheet.test.ts` | Two tests: the wrong-type message names the right sheet; empty and blank CSVs are refused as empty. Both failed before the fix. | F3, F4. |

## UI problems noticed (report only)

- U1. A wrong passcode gives no feedback: the prompt reappears unchanged with the wrong value still in it.
- U2. After entering the passcode on "Try it with sample data", only the last of the three refused uploads (the claim sheet) is retried. The circular and register go back to empty with no message, so the person has to start again. `page.tsx` keeps a single `passcodeRetry`; it needs a list.
