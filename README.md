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

## Any circular, any length: how it is read

Real circulars are often not one-page letters.
A brand's monthly scheme deck can run to 50 pages with dozens of schemes, tables pasted in as pictures, several schemes on one slide, and one table paying different products different rates.
A one-page letter or a WhatsApp message can also announce three schemes at once.
Nothing below is written for one company's documents: the same path reads a pasted message, a photo, a one-page letter and a 100-page deck.
It was tested on two real public scheme booklets from two different companies, with different layouts (results below).

```
any input
  1. text by page   PDF: unpdf (Mozilla pdf.js) takes each page's text layer. A long PDF, or a page with little text,
                    is also rendered to an image (@napi-rs/canvas) and copied word for word by DeepSeek V4.1 Flash,
                    tables as "a | b | c" rows, 10 pages at a time; both texts are kept for every page.
                    Photo: copied by the same model. Pasted text: used as it is.
  2. scheme list    the model lists every scheme with its first and last page, its kind, its heading copied word for
                    word, and whether that heading starts the scheme's own block of the page or only one row, column
                    or part of a block shared with other schemes. Long documents are read in overlapping windows of
                    6 pages, so a scheme across a window edge is seen whole.
                    Code checks every heading is on the page named; if not, the scheme is rejected and shown as such.
                    One scheme: read straight away. Several: the person picks one (short circulars run steps 2 and 3
                    at the same time, so a one-scheme circular is no slower).
  3. one scheme     only that scheme's pages go to the two readers, with a line added wherever a scheme's part of a
                    page begins ("Another scheme starts here: ..."), so neither reader takes a neighbour's rates.
                    Then the same checks as always, plus the citation rules below.
```

**Which parser, and why not LlamaParse or pdfplumber.**
The text layer comes from unpdf, a server build of Mozilla's pdf.js.
It runs inside the same Node app, costs nothing and sends the document nowhere.
pdfplumber is a Python library, so it would add a second runtime to deploy, and it has the same blind spot: it reads the text layer and cannot see a table that is a picture.
LlamaParse would read the pictures, but it is a paid cloud service that receives the brand's circular, one more vendor in the path of every request.
Rendering each page and having a cheap vision model copy it solves the picture problem directly, for under US$0.0004 a page, and the pdf.js text layer stays as a second source for quotes.

### Every value needs a page, or it is rejected

The model gives a quote for every field; code, not the model, decides the page.

- A value is cited only if code finds its quote word for word (ignoring spacing and punctuation) on one of the scheme's pages, in the page copy or the text layer. A quote may be in parts, in order (a table's column heading, then the row; or cells that are not side by side). The page on screen ("Quoted, p. 4") is the page code found it on.
- A value whose quote is on no page is **rejected**: taken out of the rule and listed first under "Check these" with the reason. It is used only if the person types it in.
- Numbers must be in their own quote. A slab paying Rs 50 per piece must quote words containing 50; a real quote holding different numbers is rejected. Lakh and crore are understood ("4.99 Lacs" is 4,99,000).
- **A rate must come from its own scheme's part of the page.** The scheme headings divide each page into parts: from a heading that starts a scheme's own block to the next such heading. Schemes split out of one shared table share that table, and text above a page's first block is shared (or carries on the scheme from the page before). A slab or cap quoted only from another scheme's part is rejected: "those words are in the part of page 28 that belongs to another scheme".
- A slab that pays nothing is rejected.
- Dates, scheme code, brand, cap and claim deadline without a citation are cleared, not guessed; missing dates block approval until the person enters them.
- Products must be quoted, or each product name must appear word for word on the pages.
- Outlet type, "counted per" and "measured in" cannot just be dropped, so an uncited value there is marked "No source" and must be confirmed.
- More flags for table-style schemes: a slab row that lists other amounts too (often a different rate per product), two slabs over the same range with different pay, and slabs that leave a gap ("up to 4.99 lakh", then "5 lakh") where nothing would be paid.

Every page in the review screen has a heading and an "Open this page of the PDF" link, so the person can check a citation against the original page.

### Results on two real scheme booklets

Two public booklets from two different companies, with different layouts:

- **Havells**, [September dealer scheme deck](https://havellspowerplus.havells.com/NotificationUpload/303_flashAttachment.pdf): 49 pages, 3 MB, slides whose tables are mostly pictures.
- **Goldmedal Electricals**, [Q3 2021-22 dealer benefit booklet](https://erp.goldmedalindia.in/Download?contentDispositionType=0&filename=7860f343-a72b-4201-bc51-17a03f52707f.pdf&path=schemefiles%2F7860f343-a72b-4201-bc51-17a03f52707f.pdf): 44 pages, 5.6 MB, dense two-column text tables, per-product quantity slabs, sales-slab credit notes, net-rate and special-rate lists.

Neither is committed to this repo; `pnpm real-pdf` runs on any PDF you download.
Each answer key was made apart from the app: a separate Claude agent read every page image and listed every scheme with its pages and benefit.
I checked 7 Havells schemes against the page images by hand; for Goldmedal a script confirmed every code and number in the key is on its page.
The numbers below are from the final code, one run each.

| Measure | Havells (49 pages) | Goldmedal (44 pages) |
|---|---|---|
| Pages read | 49, every page copied from its image, 28 s | 44, every page copied from its image, 55 s |
| Schemes listed | 100, every heading found on its page | 110, every heading found on its page |
| Answer-key schemes found | 57 of 60 (95%) | 88 of 94 (94%); the 6 missed are all price lists |
| Calculable answer-key schemes found | 47 of 49 | 80 of 80 |
| Calculable schemes read | 83 of 83, none failed | 77 of 77, none failed |
| Kept slabs that are right | 88 of 88 (80 matched automatically; 8 checked by hand: 7 tiers of one scheme that the key does not spell out, 1 scorer mismatch) | 221 of 221, all matched automatically |
| Values rejected, with the reason shown | 23 | 61, mostly readings that shifted every slab one row (caught because the threshold was not in the quoted row) and rows paying 0% |
| Time and cost for the whole booklet, every scheme | 121 s, US$0.38 (about Rs 32) | 192 s, US$0.56 (about Rs 47) |

**Borrowed slabs.**
In the first run on the Havells deck, 2 schemes took the slabs of the scheme printed next to them, and nothing flagged it.
In the final runs on both booklets, no scheme kept a slab from another scheme.
When the earlier failure is replayed through the new checks, the borrowed slabs are both rejected (their words are in the other scheme's part of the page) and flagged (the scheme list gives those amounts to the other scheme).

In use, a person reads a booklet once (under a minute, about Rs 1 to 3) and then one scheme at a time (5 to 15 s, under Rs 1 each).
The scheme list changes a little between runs (Havells: 89 to 103 entries across five runs; answer-key schemes found: 92% to 95%).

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
| List the schemes (a short circular, or 6 pages of a long one) | DeepSeek V4.1 Flash | | | 0.0007 on average | runs alongside the reading |
| Read one scheme from its pages, two readings | V4 Pro + V4.1 Flash | | | 0.0046 on average | 5 to 15 s |

A whole check (circular, register and filed claim) costs about **US$0.006 (about Rs 0.53)** and takes about 9 seconds, because the calls run in parallel.
A 49-page scheme deck costs US$0.024 (about Rs 2) and about 50 seconds to read and split into schemes, then about US$0.005 per scheme checked.
The register itself is read by code, so its size does not change the cost.
The app shows the cost of each step on screen.

## How I tested accuracy

- **Unit tests (67, no model):** the claim engine against numbers worked out by hand (slabs, free goods, retailer targets, caps, dates, outlet types, returns); the comparison of filed claims; the parser reading the messy sample register to the paisa; quote matching and highlighting; page citations, number grounding and the rejection rules; how a page divides between the schemes on it. The test text is made up and mimics common layouts, not any one company's documents.
- **Sample set with an answer key:** 10 circulars plus a WhatsApp screenshot, written like real ones: PDF letters, an email, Hinglish WhatsApp, a scheme with missing dates and case size, one with conflicting end dates, a price list that is not a scheme, a display payment and a bundle offer that cannot be calculated. Also a 356-line November sales register (Excel and text dates, lakh-style text amounts, a stray blank row, a totals row, sales returns) and a filed claim sheet with 16 planted mistakes. All fictional, generated by `scripts/make-fixtures.ts` with a fixed seed. The answer key is `fixtures/answers.json`.
- **Eval (`pnpm eval`):** runs every sample through the same path as an upload in the app (including the scheme list; a list for a one-scheme sample counts as an error, and there were none) and sorts each reading into: correct with nothing flagged, correct but flagged, wrong but flagged (caught), or **wrong and not flagged (a confident wrong answer, target zero)**.
- **Two real scheme booklets from two companies** (49 and 44 pages) against separately made answer keys of 60 and 94 schemes; see "Results on two real scheme booklets" above.
- **Independent check:** a separate Claude Code session verified setup, the browser flow, bad inputs and the eval, and fixed three small bugs with tests. See [VERIFICATION.md](VERIFICATION.md).

**Results.**

| Run | Readings | Correct, nothing flagged | Correct, flagged | Wrong but caught | Confident wrong | Totals right to the paisa | Filed-claim verdicts |
|---|---|---|---|---|---|---|---|
| Thinking on, strict schema (first settings) | 33 | 10 | 18 | 5 | **0** | 13 of 18 | 54 of 54 |
| Thinking off, JSON mode (current settings) | 33 | 18 | 15 | 0 | **0** | 18 of 18 | 54 of 54 |
| With page citations and the rejection rules | 33 | 19 | 14 | 0 | **0** | 18 of 18 | 54 of 54 |
| Final code: every input goes through the scheme list, pages divided by scheme | 33 | 17 | 16 | 0 | **0** | 18 of 18 | 54 of 54 |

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
9. **Every value has a page, from its own scheme.** Code finds the page each quote is on, divides shared pages between the schemes on them, and rejects a value it cannot cite or that comes from another scheme's part. A slab paying what the scheme list gives a neighbouring scheme is flagged.

## What I cut

- No Tally or distributor-software connection: files in, files out.
- One scheme and one brand per check. A circular with several schemes is split into them, but the person checks them one at a time; there is no monthly batch yet.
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
- **Two schemes on one page.** In the first run on the Havells deck, 2 readings took the slabs of the scheme next to them. Three things now stop this: the readers see where each scheme's part of the page begins, a rate quoted from another scheme's part is rejected, and a slab paying an amount the scheme list never gave this scheme is flagged. All three lean on the scheme list's headings and summaries, so when the list gives neither a heading of its own nor a summary for a scheme, a borrowed rate reaches the person's review unflagged.
- **One table, one rate per product type.** The scheme list now splits such a table into one scheme per column or row. A value whose cells are not side by side must be quoted in parts; when a reading does not, the value is rejected (safe, but the person types it in). Rows that list several amounts are flagged.
- **Tables that give one amount per row.** "Rs.2,00,000 | 2.50%" usually means 2.5% from 2 lakh; a reading that uses the amount as where the slab ends is flagged, and so are slabs that leave a stretch paying nothing ("up to 4.99 lakh", then "5 lakh").
- **Short text PDFs.** A one or two page PDF is read from its text layer only, so its tables have no "|" separators and dividing a page between schemes relies on the scheme list's say-so.
- **How finely a deck is split.** The scheme list sometimes splits one scheme into a row per product, or lists a price table as a scheme. 3 of 60 schemes in the answer key were missed.
- **Months without a year.** Slides often say only "Sep"; the period is then left empty and the person must enter it.
- **Invoice numbers written differently** in the register and the claim sheet (for example "INV-42" and "INV-0042") show up as "not in register".
- **Large files.** The hosted demo takes uploads up to 4 MB, because Vercel refuses requests over 4.5 MB. The Havells deck is 3 MB; the Goldmedal booklet is 5.6 MB, so it runs only locally (set `NEXT_PUBLIC_MAX_UPLOAD_MB`, see `.env.example`). PDFs are limited to 120 pages, read within the host's 300-second limit. The browser holds the whole register.
- **Model service down or slow.** Calls retry twice, then the app shows a clear error. Nothing is half-calculated.

## Time log

Full log with timestamps: [TIMELOG.md](TIMELOG.md).

- Problem chosen: 12:30 to 13:30, Monday 7 December 2026.
- Build start: 13:36.
- Everything except the live AI calls working: 14:03 (engine, parser, sample data, screens, eval script). Then a pause until 20:18 waiting on an API key.
- **First working version with real AI, end to end:** 20:56.
- Long circulars (page reading, scheme list, page citations, rejection rules) and the test on a real 49-page deck: 21:31 to 22:20.
- One general path for every input, pages divided by scheme (the borrowed-slab fix), and the test on a second company's 44-page booklet: 22:25 to 23:05.
- Final: _time to add_.

## What I would build next

- The brand side: one claims desk checking claims from hundreds of distributors, with the same engine and the same evidence on both sides, so both sides agree on the number.
- A monthly batch: every circular for the month, one register, one claim pack per brand.
- Tally and distributor-software connections, and claims sent and tracked over WhatsApp.
- History, so a claim can be traced from circular to credit note.
- Read PDF pages in the browser (pdf.js) and send them in small batches, which removes the upload limit and the 300-second limit for decks of any size.

All companies, people and numbers in the sample data are fictional.
