# ClaimBack

Check a distributor's scheme claim against the company's circular, line by line, before it is filed.

- Live demo: https://claimback-swart.vercel.app (the passcode is sent separately; it only guards the AI calls, so strangers cannot spend the API credits)
- Screen recording (2 to 3 minutes): _link to add_
- Time log: [TIMELOG.md](TIMELOG.md)
- Independent verification report: [VERIFICATION.md](VERIFICATION.md)

## The problem and the user

**User:** the accountant at a consumer-goods distributor who files scheme claims with the brands they carry, every month.
The same engine serves the brand's claims desk, which checks those claims before paying them.

**The problem.**
A brand announces trade schemes through circulars: PDFs, emails, WhatsApp forwards.
"5 to 9 cases in one bill earns 2%, 10 cases and above earns 3%, GT outlets only, combo packs excluded."
The distributor passes the discount to retailers on the invoice, then claims it back from the brand.
Today someone works the claim out by hand in Excel, scheme by scheme, invoice by invoice.
Mistakes cost money both ways: claims missed or claimed at the wrong slab are money the distributor never sees, and over-claims get the whole claim held or rejected.

**Why it matters for businesses that trade on credit.**
Every unsettled claim is credit the distributor has given the brand without agreeing to it.
When claims drag, distributors hold back payments, and the brand's collections stall.
Public examples:

- When the distributors' federation (AICPDF) said about Rs 50 crore of Honasa credit notes were unsettled, Honasa put its pending scheme claims at Rs 4.73 crore ([Inc42](https://inc42.com/buzz/distributors-body-flags-unsold-honasa-inventory-bpc-major-rubbishes-claims), [YourStory](https://yourstory.com/2024/11/honasa-clarifies-quantum-unsold-inventory-distributors-body)). Same relationship, a 10x gap in what each side thinks is owed.
- Tata Consumer distributors said some damage claims were pending for over 15 months ([Storyboard18](https://storyboard18.com/amp/how-it-works/distributor-unrest-brews-at-tata-consumer-over-1000-flag-mismanagement-poor-communication-82275.htm)); a Wipro Consumer distributor said such claims take five to six months ([BQ Prime](https://www.bloombergquint.com/business/distributors-locked-in-dispute-with-wipro-consumer-over-inventory-damaged-stock)).
- Colgate distributors in Maharashtra stopped buying over credit notes issued without GST ([Angel One](https://www.angelone.in/news/colgate-distributors-halt-purchases-maharashtra-may-12)).

**What I learned from someone who files claims:** _to fill in after the call: who they are, how many schemes a month, how claims are worked out today, how long settlement takes, why claims get rejected, roughly how much is pending._

**Why I picked this over the obvious ideas.**
Reconciliation, invoice extraction and credit scoring are what most AI-assisted builds for this brief will reach for.
Scheme claims are less obvious, the AI does the hard part (turning loosely written business rules into exact, checkable logic), and the result is a number someone can act on: money missed and money at risk.

## What it does

1. **Circular.** Upload the circular as a PDF, a photo or screenshot, or pasted WhatsApp text.
   Two different models read it independently into a rule card, and every field must quote the circular word for word.
   A long scheme deck (tested on a real 49-page one) is read page by page and split into its schemes first; the person picks the scheme to check, and every value is cited to its page.
2. **Sales register.** Upload the item-wise export from Tally or the billing software.
3. **Filed claim (optional).** Upload the claim sheet already prepared.
4. **Check the rule.** The circular sits on the left with every quoted passage highlighted; the rule sits on the right.
   Anything not backed by a quote, read differently by the two models, or left unclear by the circular is listed under "Check these".
   Nothing is calculated until a person settles each item and approves.
5. **Result.** What the scheme gives per invoice (or per retailer), what was missed, what the brand will reject and why, a claim file (.xlsx) with the evidence for every line, and a cover note.

## How to run it (under 5 minutes)

Needs Node 22 or newer and pnpm (`corepack enable` gives you pnpm).

```bash
pnpm install
cp .env.example .env.local   # then put your OpenRouter key after OPENROUTER_API_KEY=
pnpm dev
```

Open http://localhost:3000 and click **Try with sample data**.
To try your own files, start at step 1 with your circular.

Other commands:

| Command | What it does |
|---|---|
| `pnpm test` | Unit tests (no API calls) |
| `pnpm typecheck` / `pnpm lint` | Type check and lint |
| `pnpm eval` | Runs the AI steps on every sample and scores them against the answer key (costs a few US cents; `--runs 3` for stability) |
| `pnpm real-pdf path/to/deck.pdf` | Runs the long-document path on any real PDF: reads every page, lists the schemes with pages, reads every calculable scheme, prints each value with its page and everything rejected, and writes a JSON report (about US$0.30 for 50 pages) |
| `pnpm fixtures` | Regenerates the sample data (needs Google Chrome for the PDFs) |
| `pnpm build && pnpm start` | Production build |

Optional: set `DEMO_PASSCODE` in the environment of a public deployment so strangers cannot spend your API credits.

## How it works

```
circular (PDF / image / text)
  -> text: PDF text layer (unpdf), or an image transcribed by DeepSeek V4.1 Flash
  -> long or scanned PDF: every page read, the deck split into schemes, one scheme's pages passed on (see "Long circulars" below)
  -> two readings in parallel: DeepSeek V4 Pro and DeepSeek V4.1 Flash, each a JSON rule card with a quote per field
  -> code checks: every quote is really in the circular; the two readings agree; the circular's own worked example comes out the same
  -> a person settles every flag and approves

sales register / claim sheet (Excel or CSV)
  -> DeepSeek V4.1 Flash looks at the first 25 rows and says which column is which
  -> code reads every row (dates, lakh-style numbers, totals rows, returns), skipping unreadable rows with a reason

claim engine (plain TypeScript, no AI)
  -> eligibility per line (product, dates, outlet type), grouping (per line, invoice or retailer), slab, benefit, cap
  -> one sentence per number: "6 cases (144 units) reach the slab 5 to 9 cases: 2%, so 2% of Rs 23,040.00 = Rs 460.80"
  -> comparison with the filed claim: missed, under-claimed, over-claimed, not eligible, duplicate, not in the register
```

The model reads words and column headings.
It never does arithmetic, and no number from the register passes through it.

## Long circulars: tested on a real 49-page scheme deck

Real circulars are often not one-page letters.
Havells publishes its monthly dealer scheme decks as public PDFs on its dealer portal; I tested on the [September deck](https://havellspowerplus.havells.com/NotificationUpload/303_flashAttachment.pdf) (49 pages, 3 MB).
It holds about 60 schemes across lighting, fans, wires, switches, water heaters and coolers: percentage payouts, per-piece quantity slabs, value slabs, growth targets, free goods, gifts and trips, and price lists.
Most of its tables are pictures pasted into slides, so a text parser sees almost nothing on those pages.
Before this work the app read the whole deck as one circular, found only the first scheme, and could not see the tables.
The deck is not committed to this repo (it is Havells' document); `pnpm real-pdf` runs on any PDF you download.

### How a long PDF is read

```
PDF (up to 120 pages; 1 or 2 page text PDFs skip straight to the normal reading)
  1. pages      unpdf (Mozilla pdf.js) takes each page's text layer
                @napi-rs/canvas renders each page to an image; DeepSeek V4.1 Flash copies it word for word,
                tables as "a | b | c" rows; 10 pages at a time; both texts are kept for every page
  2. schemes    overlapping windows of 6 pages (1-6, 6-11, 11-16, ...), so a scheme across a window edge is seen whole
                the model lists each scheme: title, first and last page, kind, and its heading copied word for word
                code checks the heading is on the page the model named; if it is not, the scheme is rejected and shown as rejected
                duplicates from overlapping windows are merged; gifts, trips and price lists are marked "not calculable"
  3. one scheme the person picks a scheme from the list; only its pages (up to 12), each marked "=== Page N ===",
                go to the two readers, with the same checks as a short circular plus the citation rules below
```

Scanned PDFs with no text layer go through the same path, so they no longer need a photo instead.

**Which parser, and why not LlamaParse or pdfplumber.**
The text layer comes from unpdf, a server build of Mozilla's pdf.js.
It runs inside the same Node app, costs nothing and sends the document nowhere.
pdfplumber is a Python library, so it would add a second runtime to deploy, and it has the same blind spot: it reads the text layer and cannot see a table that is a picture.
LlamaParse would read the pictures, but it is a paid cloud service that receives the brand's circular, one more vendor in the path of every request.
Rendering each page and having a cheap vision model copy it solves the picture problem directly, for under US$0.0004 a page, and the pdf.js text layer stays as a second source for quotes.

### Every value needs a page, or it is rejected

The model gives a quote for every field; code, not the model, decides the page.

- A value is cited only if code finds its quote word for word (ignoring spacing and punctuation) on one of the scheme's pages, in the page copy or the text layer. The page on screen ("Quoted, p. 4") is the page code found it on.
- A value whose quote is on no page is **rejected**: taken out of the rule and listed first under "Check these" as "Rejected: ..., because the quoted words are not in the circular". It is used only if the person types it in.
- Numbers must be in their own quote. A slab paying Rs 50 per piece must quote words containing 50; a real quote holding different numbers is rejected ("its numbers are not in the words it quotes"). Lakh and crore are understood ("4.99 Lacs" is 4,99,000).
- A slab that pays nothing is rejected.
- Dates, scheme code, brand, cap and claim deadline without a citation are cleared, not guessed; missing dates block approval until the person enters them.
- Products must be quoted, or each product name must appear word for word on the pages.
- Outlet type, "counted per" and "measured in" cannot just be dropped, so an uncited value there is marked "No source" and must be confirmed.
- Two more flags for slide-style tables: a slab row that lists other amounts too (often different rates for different products in one row), and two slabs over the same range with different pay.

Every page in the review screen has a heading and an "Open this page of the PDF" link, so the person can check a citation against the original page.

### Results on the 49-page deck

The answer key was made separately from the app: a separate Claude agent read every page image (zooming into faint ones) and listed 60 schemes, 49 of them calculable from a sales register, with their pages and benefits.
I checked 7 schemes against the page images by hand.
`pnpm real-pdf` produced the report and a small script matched it to the key.

| Measure | Result |
|---|---|
| Pages read | 49 of 49, every page copied from its image, in 42 s |
| Schemes listed | 94, every heading found on its page, 0 rejected |
| Answer-key schemes found | 57 of 60 (95%) |
| Calculable answer-key schemes found | 46 of 49 |
| Entries not in the key | 37, mostly one scheme split into rows per product, and price tables |
| Calculable schemes read | 56 of 56 in 55 s, none failed |
| Values rejected for no citation | 21 (for example, page 13 pairs value slabs with credit notes in separate picture columns and then with Amazon vouchers in a second table; the reading that joined them was rejected, and the person is asked) |
| Kept slabs whose numbers match the key | 80 of 93 automatically; I checked the other 13 by hand: most were the scorer pairing a reading with the wrong key entry, and 4 real errors are listed under failure modes |
| Whole deck, every calculable scheme | 98 s and US$0.28 (about Rs 25) |

In use, a person reads the deck once (about 50 s, about Rs 2) and then one scheme at a time (5 to 15 s, under Rs 1 each).
A second run listed 92 schemes (60 calculable), so the scheme list changes a little between runs.

## Framework and model choices

| Choice | Why |
|---|---|
| Next.js 16 + TypeScript | One language and one repo for the screens and the API; deploys as a single app. |
| No agent framework | The steps never change, so a fixed pipeline with 2 to 4 model calls is cheaper, faster and testable. An agent loop would add cost and randomness and buy nothing here. |
| OpenRouter | One key and one API for any model; it reports the cost of every call, which the app shows. |
| DeepSeek V4 Pro (`deepseek/deepseek-v4-pro-0813`, pinned) reads circulars | The larger model where a mistake costs money. Pinned snapshot so results are reproducible. |
| DeepSeek V4.1 Flash (`deepseek/deepseek-v4.1-flash-1017`) for the second reading, column mapping and image transcription | Very cheap and fast, and the DeepSeek model that accepts images. A second model gives a second, independent reading. |
| Thinking off, plain JSON mode, Zod validation | Measured on the real prompt: thinking on took 20 to 90 s per reading and sometimes ran to the token limit; thinking off took 2 to 6 s with the same answers on 6 sample circulars. Strict schema mode was slower than JSON mode plus Zod, and Zod still rejects any answer that does not fit the schema (one retry, then an error). |
| SheetJS, unpdf | Read Excel/CSV and PDF text locally; no paid parsing service. |
| @napi-rs/canvas + a vision model for PDF pages | Scheme decks put their tables in pictures. Rendering each page and having DeepSeek V4.1 Flash copy it reads those tables for under US$0.0004 a page, inside the same app (see "Long circulars" for why not LlamaParse or pdfplumber). |
| Vitest | Fast tests for the engine, parser and quote matching. |
| No database | Nothing is stored; files are read for one check and forgotten. History is the first thing a real product would add. |
| Built with Claude Code | AI coding tool used for the whole build; every result above was checked by running it. |

**Tradeoffs named.**
Both readers come from one model family, so their mistakes are less independent than two vendors' would be; the quote check and the worked-example check do not depend on that.
Thinking off is faster but could matter on harder circulars than my samples; it is one setting (`effort` in `src/lib/server/circular.ts`) and the eval measures the effect.
All model calls live in one file (`src/lib/server/llm.ts`), and every model is an environment variable, so swapping models needs no code change.

## Cost per request (measured)

Measured on the sample files with OpenRouter's reported cost, 7 December 2026.

| Step | Model | Tokens in | Tokens out | Cost (US$) | Time |
|---|---|---|---|---|---|
| Read circular (Winter Care PDF) | DeepSeek V4 Pro | 3,329 | 776 | 0.0045 | 3.0 s |
| Second reading | DeepSeek V4.1 Flash | 3,330 | 642 | 0.0007 | 3.4 s |
| Transcribe a WhatsApp screenshot | DeepSeek V4.1 Flash | 309 | 953 | 0.0008 | 5.7 s |
| Map sales-register columns | DeepSeek V4.1 Flash | 2,941 | 79 | 0.0007 | 1.9 s |
| Map claim-sheet columns | DeepSeek V4.1 Flash | 1,768 | 32 | 0.0002 | 1.0 s |

| Copy one page of a long PDF from its image | DeepSeek V4.1 Flash | | | 0.00035 on average | 10 pages in parallel |
| List the schemes in 6 pages | DeepSeek V4.1 Flash | | | 0.0007 on average | |
| Read one scheme from its pages, two readings | V4 Pro + V4.1 Flash | | | 0.0046 on average | 5 to 15 s |

A whole check (circular, register and filed claim) costs about **US$0.006 (about Rs 0.53)** and takes about 9 seconds, because the calls run in parallel.
A 49-page scheme deck costs US$0.024 (about Rs 2) and about 50 seconds to read and split into schemes, then about US$0.005 per scheme checked.
The register itself is read by code, so its size does not change the cost.
The app shows the cost of each step on screen.

## How I tested accuracy

- **Unit tests (48, no model):** the claim engine against numbers worked out by hand (slabs, free goods, retailer targets, caps, dates, outlet types, returns); the comparison of filed claims; the parser reading the messy sample register to the paisa; quote matching and highlighting; page citations, number grounding and the rejection rules.
- **Sample set with an answer key:** 10 circulars plus a WhatsApp screenshot, written like real ones: PDF letters, an email, Hinglish WhatsApp, a scheme with missing dates and case size, one with conflicting end dates, a price list that is not a scheme, a display payment and a bundle offer that cannot be calculated. Also a 356-line November sales register (Excel and text dates, lakh-style text amounts, a stray blank row, a totals row, sales returns) and a filed claim sheet with 16 planted mistakes. All fictional, generated by `scripts/make-fixtures.ts` with a fixed seed. The answer key is `fixtures/answers.json`.
- **Eval (`pnpm eval`):** runs the app's own AI code path on every sample and sorts each reading into: correct with nothing flagged, correct but flagged, wrong but flagged (caught), or **wrong and not flagged (a confident wrong answer, target zero)**.
- **A real 49-page scheme deck** against a separately made answer key of 60 schemes; see "Results on the 49-page deck" above.
- **Independent check:** a separate Claude Code session verified setup, the browser flow, bad inputs and the eval, and fixed three small bugs with tests. See [VERIFICATION.md](VERIFICATION.md).

**Results.**

| Run | Readings | Correct, nothing flagged | Correct, flagged | Wrong but caught | Confident wrong | Totals right to the paisa | Filed-claim verdicts |
|---|---|---|---|---|---|---|---|
| Thinking on, strict schema (first settings) | 33 | 10 | 18 | 5 | **0** | 13 of 18 | 54 of 54 |
| Thinking off, JSON mode (current settings) | 33 | 18 | 15 | 0 | **0** | 18 of 18 | 54 of 54 |
| Current code, with page citations and the rejection rules | 33 | 19 | 14 | 0 | **0** | 18 of 18 | 54 of 54 |

**Bad inputs** (each gives a clear message and no number): a sales register uploaded as the circular, a circular uploaded as the register, an empty or whitespace-only file, a .docx, a file over 4 MB, a damaged PDF, an empty spreadsheet (refused before any model call), a price list (flagged as not a scheme), a scheme with no dates (approval blocked until a person enters them).

## How it catches being wrong

1. **Quote check.** Every field that drives money must quote the circular. Code checks the quote is really there (ignoring spacing and punctuation, not words or digits). A missing or invented quote blocks approval.
2. **Two readings.** A second model reads the circular separately. Any field where they differ is shown side by side for a person to pick.
3. **The circular's own example.** If the circular gives a worked example, code recomputes it with the rule as read. A mismatch blocks approval.
4. **Questions instead of guesses.** The models are told to leave unclear values empty and ask, for example "valid this month" or a missing case size.
5. **Parts it cannot calculate are named**, not guessed (display payments, bundles across products, incremental slabs), and left out of the claim.
6. **A person approves the rule.** Nothing is calculated before that, and any change after approval needs approval again.
7. **Code does the money.** Every rupee comes from the approved rule and the register, with a sentence saying how.
8. **The sheet reader refuses** when fewer than half the rows can be read, which usually means the columns were misread.

## What I cut

- No Tally or distributor-software connection: files in, files out.
- One scheme and one brand per check. A long deck is split into its schemes, but the person checks them one at a time; there is no monthly batch yet.
- Scheme types it does not calculate: display or visibility payments, bundles needing different products, incremental slabs, price-drop and damage claims. They are flagged, not guessed.
- No login, database or history; an optional passcode protects a public demo.
- Drafts only: nothing is sent to the brand automatically.
- English screens; circulars in Hinglish are read fine.

## Failure modes I know about

- **Both models misread the same rule the same way, with a real quote.** The quote check passes and the readings agree. Only the worked-example check or the person reviewing the highlighted passage catches it. Same-family models make this more likely.
- **Product names that differ from the circular's wording.** Matching is by words and pack sizes; a product written very differently is not ticked. The product list shows every product with the reason, and the person can tick it.
- **Free goods are valued at the line's billing rate.** Some brands reimburse at landing price instead.
- **Slabs in cases need case sizes.** If neither the circular nor the register gives one, approval is blocked until a person enters it.
- **Transcribed images.** Quotes are checked against the transcription, not the image itself, so a transcription error can pass. The screen says the text was transcribed, and for PDFs each page links to the original page. Copies of decorative text vary between runs (one run read a logo's year as 1919, another as 1978).
- **Two schemes on one slide.** On the real deck, 2 readings took the slabs of the neighbouring scheme on the same slide. The quote is real and on the right page, so the citation check passes; the highlighted passage and the second reading are what catch it.
- **One row, one rate per product type.** On the real deck, 2 readings applied one column of a per-product table (for example commercial versus residential coolers) to every product. Such rows are now flagged ("its row also lists ..."), but the person has to set the right rate.
- **How finely a deck is split.** The scheme list sometimes splits one scheme into a row per product, or lists a price table as a scheme. 3 of 60 schemes in the answer key were missed.
- **Months without a year.** Slides often say only "Sep"; the period is then left empty and the person must enter it.
- **Invoice numbers written differently** in the register and the claim sheet (for example "INV-42" and "INV-0042") show up as "not in register".
- **Large files.** Uploads are limited to 4 MB (the 49-page deck is 3 MB) and PDFs to 120 pages; a bigger deck has to be split first. The browser holds the whole register.
- **Model service down or slow.** Calls retry twice, then the app shows a clear error. Nothing is half-calculated.

## Time log

Full log with timestamps: [TIMELOG.md](TIMELOG.md).

- Problem chosen: 12:30 to 13:30, Monday 7 December 2026.
- Build start: 13:36.
- Everything except the live AI calls working: 14:03 (engine, parser, sample data, screens, eval script). Then a pause until 20:18 waiting on an API key.
- **First working version with real AI, end to end:** 20:56.
- Long circulars (page reading, scheme list, page citations, rejection rules) and the test on a real 49-page deck: 21:31 to 22:20.
- Final: _time to add_.

## What I would build next

- The brand side: one claims desk checking claims from hundreds of distributors, with the same engine and the same evidence on both sides, so both sides agree on the number.
- A monthly batch: every circular for the month, one register, one claim pack per brand.
- Tally and distributor-software connections, and claims sent and tracked over WhatsApp.
- History, so a claim can be traced from circular to credit note.

All companies, people and numbers in the sample data are fictional.
