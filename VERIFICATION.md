# ClaimBack verification

Verified on Monday 7 December 2026, 20:24 to 21:20 IST, on macOS with Node 22.16.0 and pnpm 12.8.1, by a second Claude Code session.
The dev server ran on port 3200 (`claimback-verify` in `.claude/launch.json`) in the built-in browser pane.
No UI files were edited here.

The code changed under the verification twice, so results are given per setting:

- **First settings** (until 20:55): reader `deepseek/deepseek-v4-pro` and second reader `deepseek/deepseek-v4.1-flash-1017`, thinking on, strict JSON schema; the old three-card page.
- **Current settings** (from 20:55, per the file times of `llm.ts`, `circular.ts` and `sheet.ts`): reader `deepseek/deepseek-v4-pro-0813`, second reader `deepseek/deepseek-v4.1-flash-1017`, thinking off, plain JSON mode with Zod; from 21:00 the new five-step wizard at `/`.

Everything that depends on the model or the page was run again on the current settings between 21:09 and 21:19.

## Summary

| Area | Result |
|---|---|
| Setup from a clean copy | Pass, except `tsc --noEmit` on a fresh clone (F1, not fixed) |
| `pnpm build` on the current UI | Pass (21:18, in the repo, with the dev server running) |
| Fixtures byte-identical | Fail, fixed (F2) |
| Winter Care sample end to end | Pass on both pages and both settings: Rs 42,029.51 on 50 invoices, 54 of 54 verdicts right |
| 11 sample circulars | First settings: 3 wrong results (F8, F9, F10), all fixed. Current settings on `/`: every scheme sample matches the key; every unclear, not-a-scheme and cannot-calculate sample is stopped before a number |
| Bad inputs | Pass on both pages; 2 message bugs fixed (F3, F4) |
| Approval clearing, export, cover note | Pass on both pages; 2 bugs fixed (F6, F7); UI gaps reported |
| Passcode | Pass on the current `/`; the old page had 2 UI bugs, both gone |
| Eval, 3 runs | First settings: 0 confident wrong, 13 of 18 totals right. Current settings, twice: 0 confident wrong, 18 of 18 totals right |
| Tests | 25 at the start; 40 now (11 added here, 4 added by the main session), all passing |

AI spend for the whole verification was about US$0.81: three evals (US$0.33, US$0.16, US$0.13) and about US$0.19 of browser runs.

## 1. Setup as a stranger would

The repo was copied to a clean folder without `node_modules`, `.next`, `.env*`, `next-env.d.ts` and `tsconfig.tsbuildinfo`, and set up from scratch, at the start and again at 21:05.

| Check | Result | Notes |
|---|---|---|
| `pnpm install --frozen-lockfile` | Pass | 377 packages, lockfile in sync. |
| `pnpm test` | Pass | 25 of 25 at the start, 40 of 40 at the end. |
| `pnpm exec tsc --noEmit` on a fresh clone | **Fail** | `src/app/layout.tsx(20,50): error TS2304: Cannot find name 'LayoutProps'.` See F1. |
| `pnpm exec tsc --noEmit` after `next build` or `next typegen` | Pass | Also passes in the repo at 21:19. |
| `pnpm lint` | Pass | No warnings. |
| `pnpm build` | Pass | Clean copy at 21:05; repo at 21:18 on the current UI with the 3200 dev server running (no complaint, server still answered afterwards). Routes: `/` static, `/api/circular` and `/api/sheet` dynamic. |
| `pnpm fixtures` twice, byte-identical | **Fail, fixed** | The five sample PDFs changed on every run. See F2. After the fix, two runs in the clean copy and two in the repo give the same SHA-256 for all 15 files, and the clean copy matches the repo. |

## 2. API key

`.env.local` did not exist at the start, so the user was asked to create it; the key appeared at 20:38.
Only the presence of `OPENROUTER_API_KEY` was checked; its value was never printed.
With no key, the app says "No OpenRouter API key. Add OPENROUTER_API_KEY to .env.local (or the host's environment) and restart." under the circular and the register.

## 3. Browser run

### 3a. Sample data (Winter Care)

| Check | Old page, first settings | `/`, current settings (21:14) |
|---|---|---|
| Register read | 356 lines, all 10 columns mapped right | 356 lines |
| Claim sheet read | 50 rows | 50 rows |
| Circular read | 55.6 s, US$0.0124 | 3.5 s, US$0.0063 |
| Items to check | 2: "Outlets: the two readings differ" (`general_trade` vs `GT outlets`, a false alarm, F5) and "The two readings pick different products" (the combo pack, which the circular excludes) | None; "Every rule is quoted from the circular and both readings agree" |
| How they were settled | Outlets: both readings mean GT, as the circular says "GT outlets only". The second reading was picked first to test it (this exposed F5), then kept after the fix. Products: the combo is excluded by the circular, so the exclusion was confirmed. | Nothing to settle |
| Scheme gives | Rs 42,029.51 on 50 invoices (key: Rs 42,029.51) | Rs 42,029.51 on 50 invoices |
| You claimed / missed / at risk | Rs 40,441.67 / Rs 4,688.64 / Rs 3,100.80 | Same |
| Verdicts against `expectedVerdicts` | 54 of 54 invoices right (39 ok, 5 missed, 3 under, 3 over, 3 not eligible, 1 duplicate, 1 not in register) | 54 of 54 |

### 3b. The 11 sample circulars

| Sample | First settings (old page, before fixes) | Current settings on `/` (21:14 to 21:17) | Verdict |
|---|---|---|---|
| s1 Winter Care | 2 items (see 3a); Rs 42,029.51. One read took 194 s (F11). | Nothing to check; Rs 42,029.51 on 50 invoices; 4.0 s. | Pass |
| s2 Face Wash | Nothing flagged, rule "flat Rs 4", total **Rs 76.00** against the key's Rs 5,548.00: a confident wrong answer (F8). | Nothing to check; "any quantity: Rs 4.00 per unit"; Rs 5,548.00 on 19 lines; 4.0 s. | Fail, fixed |
| s3 Shampoo | 2 items: outlets `retail` vs `all retail outlets`, slab 0+ vs 12+. Either outlet reading gives **Rs 0.00** (F10). After the guard, the rule stops with "None of the outlet types in the register (General Trade, Modern Trade, Wholesale) is one the scheme names (retail)"; clearing the outlets gives Rs 7,745.52. | 1 item: slab 0+ vs 12+ (both "1 free for every 12", as the circular says); outlets "All outlets". Settled with the first reading: Rs 7,745.52 on 13 lines; 4.0 s. | Fail, fixed |
| s4 Dishwash target | Nothing flagged, Rs 1,129.24 for 3 retailers. 180 s. | Nothing to check; Rs 1,129.24 for 3 retailers; 5.6 s. | Pass |
| s5 Toothpaste text | Nothing flagged, Rs 1,634.40 on 3 invoices. | Nothing to check; Rs 1,634.40; 4.4 s. | Pass |
| s5img Screenshot | Transcript faithful word for word; Rs 1,634.40. | Nothing to check; Rs 1,634.40; 9.2 s. | Pass |
| s6 Detergent | 4 items; Approve stays off after ticking every item. | 4 items (no start date, no end date, "Valid this month" question, case size question). After settling all: "Enter units per case for ZENVIO DETERGENT POWDER 1 KG", and the dates would block next. | Pass |
| s7 Price revision | "Not a trade scheme", both readings agree. | "This is not a trade scheme ... Both readings agree, so there is nothing to claim." 6.8 s. | Pass |
| s8 Shelf display | 3 items incl. "cannot be calculated ... ClaimBack leaves it out of the claim". After ticking them the rule still paid a flat Rs 500 slab: **Rs 17,000.00** for 34 retailers (F9). | 4 items (3 questions and "cannot be calculated"). After settling all: "The rule has no slabs", Approve off. | Fail, fixed |
| s9 Conflicting end dates | 2 items: end date 25 vs 30 Nov, plus a question. | 1 item: "Which end date is correct?" naming both dates; the rule shows 1 to 30 Nov. Approve off until it is answered; ticking "Answered. The rule is set correctly" gives Rs 1,960.00, which is the person's decision. | Pass |
| s10 Bundle | 2 items: slabs differ (`0+: flat Rs 30` vs none) and "cannot be calculated". After settling: "The rule has no slabs". | Same 2 items; after settling all: "The rule has no slabs", Approve off. 2.8 s. | Pass |

### 3c. Bad inputs

All of these were run on the old page and again on `/` with the current settings (21:17 to 21:18), with the same messages.

| Input | Message | Verdict |
|---|---|---|
| Sales register (.xlsx) as the circular | "Upload the circular as a PDF, an image (PNG or JPG), or a text file, or paste its text." | Pass |
| Circular (.pdf) as the register | "Upload the register as Excel (.xlsx or .xls) or CSV." | Pass |
| Empty .txt as the circular | "There is almost no readable text in this circular. Check the file or paste the text." | Pass |
| Random image (a drawn landscape, no text) | "There is almost no readable text in this circular. Check the file or paste the text." | Pass |
| .docx as the circular | "Upload the circular as a PDF, an image (PNG or JPG), or a text file, or paste its text." | Pass |
| 4.5 MB file as the circular / register | "That file is larger than 4 MB. Upload a smaller copy." / "... smaller export." | Pass |
| Damaged PDF | "This PDF could not be opened. It may be damaged or password-protected." | Pass |
| Claim sheet as the register | "This does not look like an item-wise sales register. Upload the register exported from Tally or your billing software." | Pass |
| Register as the claim sheet (extra) | "This does not look like a claim sheet. It should list the amount claimed per invoice or per retailer." | Pass |
| .txt as the claim sheet | First said "Upload the **register** as Excel". Now "Upload the claim sheet as Excel (.xlsx or .xls) or CSV." | Fail, fixed (F3) |
| Empty .csv as the register | First went to the model. Now "The spreadsheet is empty." with no model call. | Fail, fixed (F4) |

### 3d. Approval, export, cover note

| Check | Result |
|---|---|
| Edit slab 1 from 2% to 2.5% after approving | Pass on both pages: approval clears; on `/` the Result step locks and "Approve and work out the claim" comes back. |
| Put it back to 2% | Approval comes back by itself, because approval belongs to that exact rule. By design. |
| Untick Body Lotion 100 ml after approving | Pass on both pages: approval clears ("1 of 16 are in this scheme", Result locked); re-ticking restores it. |
| Download the claim file | Captured in the page (not saved to Downloads) and opened with SheetJS; done on the old page and twice on `/` (last at 21:15). `claimback-ZHC-NOV26-014.xlsx` has sheets Summary, Claim, Check vs filed claim, Scheme lines not counted. Claim: 50 rows summing to Rs 42,029.51; Summary amount 42029.51. Check: 55 rows (39 Correct, 5 Missed, 3 Under-claimed, 3 Over-claimed, 3 Not eligible, 1 Duplicate, 1 Not in register), claimed Rs 40,441.67. Not counted: 42 lines, each with a reason. Pass. |
| Copy the cover note | Text right: "claim of ₹42,029.51 under scheme ZHC/NOV26/014 (Winter Care Bonanza), covering 50 invoices to 27 retailers", documents "Retailer-signed invoice copies must be submitted with the claim". Punctuation bug fixed (F6). The pane blocks clipboard writes, and the app shows nothing when that happens (U1). |

### 3e. Passcode

| Check | Old page | `/` (21:02, same page code as now) |
|---|---|---|
| Prompt appears with `DEMO_PASSCODE` set | Pass | Pass ("This demo needs a passcode") |
| Wrong passcode | Refused, but no message | Pass: "That passcode was not accepted. Try again." |
| Right passcode on "Try with sample data" | Only the claim sheet was retried; circular and register silently dropped | Pass: all three loaded |
| Passcode removed, server restarted | Pass | Pass |

The test passcode was a made-up value; `.env.local` was put back to the user's key plus the empty `DEMO_PASSCODE=` line.

## 4. Eval (`pnpm eval --runs 3`)

| | First settings, before the guards | Current settings, all fixes (21:04) | Current settings, rerun (21:09) |
|---|---|---|---|
| Code | F2 to F7 in; F8 to F10 not yet | All fixes | All fixes |
| Correct, nothing flagged | 10 | 18 | 18 |
| Correct, flagged for a look | 18 | 15 | 15 |
| Wrong, flagged (caught) | 5 | 0 | 0 |
| **Wrong and not flagged (confident wrong)** | **0** | **0** | **0** |
| Errors | 0 | 0 | 0 |
| Scheme totals right to the paisa | 13 of 18 | 18 of 18 | 18 of 18 |
| Average per circular | US$0.0101, 67.7 s | US$0.0048, 4.9 s | US$0.0040, 4.3 s |
| Whole eval | US$0.33, 10.4 min | US$0.16, 0.8 min | US$0.13, 0.7 min |
| Register | 356 of 356 lines, value matches the key | Same | Same |
| Claim sheet | 50 of 50 rows | Same | Same |
| Filed claim verdicts | 54 of 54 | 54 of 54 | 54 of 54 |

With the first settings, s2 was wrong 3 of 3 times and s3 2 of 3 times.
They counted as "caught" only because the two models happened to word another field differently; the F8 and F10 guards make the catch deliberate.
On the current settings, s3 is flagged in every run only for the equivalent "0+ vs 12+" slab wording, and s9 gives Rs 1,960.00 with its end-date question open; the eval counts both as correct but flagged.
The speed and cost change comes from the main session's switch to thinking off; the accuracy change comes from both the switch and the fixes, and the two cannot be separated from these runs.
`fixtures/eval-results.json` holds the 21:09 rerun, and its numbers are in the README Results table.

## Findings

### F1. `tsc --noEmit` fails on a fresh clone (not fixed)

1. Clone, `pnpm install`, `pnpm exec tsc --noEmit`.
2. `error TS2304: Cannot find name 'LayoutProps'.`

`LayoutProps` is generated into `.next/types` by `next dev`, `next build` or `next typegen`, and `next-env.d.ts` is gitignored.
Suggested fix, not applied because `package.json` was out of scope: `"typecheck": "next typegen && tsc --noEmit"`.

### F2. `pnpm fixtures` is not byte-identical (fixed)

1. `pnpm fixtures`, hash `public/samples/*`, run again, hash again.
2. The five PDFs differ: Chrome writes the print time into `/CreationDate` and `/ModDate`.

### F3. Claim-sheet file-type message says "register" (fixed)

Upload a `.txt` as the claim sheet: "Upload the register as Excel (.xlsx or .xls) or CSV."

### F4. An empty spreadsheet costs a model call (fixed)

Upload an empty `.csv` as the register: SheetJS returns one blank row, so the `raw.length === 0` check passed and the file went to the column mapper.

### F5. "GT outlets" did not match "General Trade" (fixed)

1. Try it with sample data (first settings). The readings differ on outlets: `general_trade` and `GT outlets`.
2. Pick the second reading (it says exactly what the circular says), settle the product item, approve.
3. Scheme gives Rs 0.00; all 50 filed rows "at risk", each with "Sold to a General Trade outlet; the scheme is for GT outlets only".

`canonicalChannel` did not drop words like "outlets" or "only", so it also raised the false "readings differ" item.

### F6. Cover note punctuation (fixed)

The cover note joined the circular's conditions with "; " after each had its own full stop: "...not eligible.; Discount...", "Deadline 31 Dec 2026..".
The Summary sheet's "Documents to attach" had the same problem.

### F7. Combo pack got the 100 ml case size (fixed)

In the Winter Care product table, "ZENVIO BODY LOTION COMBO 100ML+200ML" showed 48 units per case, because "Body Lotion 100ml: 48" matches its name.
Anyone ticking the combo would get wrong case counts.
Now a product gets the circular's case size only when exactly one size matches it.

### F8. "A flat discount of Rs. 4 per unit" read as flat Rs 4 per line (fixed)

1. Load "Face Wash Rs 4 off (PDF)" with the sample register (first settings).
2. Both readings say `flat 4`, the quote is really in the circular, there is no worked example, so nothing is flagged.
3. Approve: Rs 76.00 (19 lines x Rs 4) against the key's Rs 5,548.00.

Fixed two ways.
A code check (`slabQuoteConflict` in `review.ts`) flags any slab whose own quote says "per unit" or "per case" when the rule pays it another way, so two models making the same mistake can no longer pass.
One sentence in the reading prompt says "Rs 4 per unit" is per_unit even when called a flat discount.

### F9. The part that "cannot be calculated" was calculated anyway (fixed)

1. Load "Shelf display payment (cannot calculate)" with the sample register (first settings).
2. The item says "ClaimBack leaves it out of the claim"; tick "Understood: leave this part out" and the two questions.
3. Approve: Rs 17,000.00 for 34 retailers, from a flat Rs 500 slab whose quote is the visibility sentence.

Now a slab whose quote lies inside a part marked as impossible to calculate is left out of the draft, so the item's promise holds.
s8 and s10 then end at "The rule has no slabs".

### F10. An outlet limit no register line meets gave a silent zero (fixed)

1. Load "Shampoo buy 12 get 1 (email text)" (first settings). The circular says "for all retail outlets".
2. The readings give outlets `retail` (or `all retail outlets`, or `all` in the eval).
3. Approve: Rs 0.00, every line "Sold to a General Trade outlet; the scheme is for retail only".

If both readings had said `retail`, nothing would have been flagged.
The engine now stops with a clear message when the scheme's outlets match none of the outlet types in the register.
A prompt sentence also says "all outlets" or "all retail outlets" is no limit.

### F11. A slow model can outlast the route's time limit (not fixed)

`/api/circular` has `maxDuration = 120`, but `llm.ts` waits up to 110 s per attempt and retries twice.
With the first settings, two browser reads took 194 s and 180 s, so on a host that enforces `maxDuration` the request would be cut off and the user would see "The server returned an error (504)".
With the current settings reads take 2 to 10 s, so this is now rare.
Suggested fix: give each request a total time budget below `maxDuration` and skip retries that cannot finish within it.

### F12. Conditions in the cover note are not always documents (not fixed)

With the first settings the model put "GT outlets only. Modern Trade, wholesale and institutional sales are not eligible" into `conditions`, and the cover note said "we are also sending: GT outlets only...".
With the current settings the condition was "Retailer-signed invoice copies must be submitted with the claim", which reads fine.
Suggested fix: in the prompt, limit `conditions` to proofs and documents.

## Changes made

All of these except the last four rows are in the main session's commit `ccd7596`.

| File | Change | Why |
|---|---|---|
| `scripts/make-fixtures.ts` | Pins `/CreationDate` and `/ModDate` in each printed PDF (same length, so byte offsets stay valid). | F2 |
| `public/samples/*.pdf` (5) | Regenerated with the fixed script; only the two date fields changed, the text extracts the same. | F2 |
| `src/lib/server/sheet.ts` | `readWorkbook` names the sheet being read in its message; a sheet of blank rows counts as empty. | F3, F4 |
| `src/lib/server/sheet.test.ts` | 2 tests. | F3, F4 |
| `src/lib/normalize.ts` | `canonicalChannel` drops trailing "outlets", "stores", "shops", "channel", "only". | F5 |
| `src/lib/client/exportClaim.ts` | Conditions lose their own closing full stops before being joined (cover note and Summary sheet). | F6 |
| `src/lib/client/exportClaim.test.ts` (new) | 1 test. | F6 |
| `src/lib/rule.ts` | Circular case size only when one size matches a product; slabs from a part marked impossible to calculate are left out of the draft. | F7, F9 |
| `src/lib/review.ts` | New item when a slab's quote says "per unit" or "per case" but the rule pays it differently. | F8 |
| `src/lib/review.test.ts` (new) | 3 tests. | F8 |
| `src/lib/engine.ts` | Blocker when the scheme's outlets match no outlet type in the register. | F10 |
| `src/lib/engine.test.ts` | 2 tests. | F5, F10 |
| `src/lib/normalize.test.ts` | 3 tests (channel wording, combo case size, cannot-calculate slab). | F5, F7, F9 |
| `src/lib/server/circular.ts` | Two prompt sentences: per unit and per case are not flat; "all outlets" is no limit. | F8, F10 |
| `VERIFICATION.md` | This report (the commit has an early draft). | |
| `fixtures/eval-results.json` | Written by `pnpm eval` (21:09 rerun). | Eval output |
| `README.md` | Only the "Thinking off, JSON mode (current settings)" row of the Results table, as asked. | Eval numbers |
| `TIMELOG.md` | One row for this verification, added at 21:10 under the original brief, before the main session asked to keep the file to itself. | |

Each fix from F3 to F10 has at least one test that failed before the fix and passes after it; F2 was checked by running the generator twice.

## UI problems noticed (report only)

On the current `/`:

- U1. "Copy the cover note" gives no feedback when the browser refuses the clipboard: the error is swallowed. Show a message, or select the text for a manual copy.
- U2. After editing a slab value, the "Quoted" tick stays next to the edited number, and "The circular's own example comes out the same" stays as it was. The example check is computed once at read time; recompute it from the draft (`checkExamples(reading, draft.slabs, draft.measure)`) and drop "Quoted" when the value no longer matches the reading.
- U3. After a person settles items where the readings differed or part of the scheme cannot be calculated, the banner still says "Every rule is quoted from the circular and both readings agree" (seen on s8). It should say the items were settled by a person.
- U4. At phone width (375 px) the results table is 640 px wide inside a sideways scroller: Result, Claimed, Scheme gives and Difference are off screen with no cue, and the tab row is cut off ("Correct c").
- U5. On s10, the "Slabs: the two readings differ" item offers the first reading "0+: flat Rs 30", but after F9 that slab is left out because it comes from the bundle. The option should say so.
- U6. "Not claimed" in the Claimed column wraps onto two lines at desktop width.
- U7. Unticking a product removes its row from the default list ("1 of 16 are in this scheme"); getting it back needs "Show all 16". Keep unticked rows visible until the list is reloaded.
- U8. The product checkboxes have no accessible name (no label or `aria-label`); the old page had "Include ZENVIO BODY LOTION 100 ML". A screen reader cannot tell which product a box is for.
- U9. The filed claim sheet stays loaded when another circular is read, so the Face Wash, Shampoo and other results say "You claimed Rs 40,441.67" and compare against the Winter Care claim sheet (whose heading names scheme ZHC/NOV26/014) with no warning.
- U10. Seen once, not reproduced: after "Try with sample data", picking another sample circular from step 1 also cleared the sales register.

On the old page (replaced at about 21:00; kept for the record): a wrong passcode gave no message, and after the right passcode only the last of three refused uploads was retried. Both are fixed on `/`.

Outside the UI, for the main session: the README's accuracy section still says "Unit tests (39, no model)" and that the verification "fixed three small bugs"; it is now 40 tests and 9 fixes. Not edited here, as asked.
