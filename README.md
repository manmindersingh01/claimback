# ClaimBack

ClaimBack checks a distributor's scheme claim against the brand's circular, line by line, before it is filed.
Every rule it uses is cited to the exact words and page it came from, and anything it cannot cite is rejected.
Provable, not probable.

- Live demo: https://claimback-swart.vercel.app (the passcode is sent separately; it only guards the AI calls)
- Screen recording: sent with the email (`claimback-demo.mp4`)
- Time log: [TIMELOG.md](TIMELOG.md)

## The problem

**The user** is the accountant at a distributor (consumer goods, electricals) who files scheme claims with the brands they carry, every month.

Brands announce trade schemes in circulars: PDF letters, 50-page slide decks, WhatsApp forwards.
"5 to 9 cases in one bill earns 2%, 10 and above earns 3%, general trade outlets only."
The distributor gives the discount to retailers on the invoice, then claims it back from the brand.
Today the claim is worked out by hand in Excel.
Missed invoices and wrong slabs are money never recovered; over-claims get the whole claim held or rejected.
Every unsettled claim is credit the distributor has given the brand without agreeing to it.

**How I found it.**
Instead of starting from a familiar AI use case, I looked for what distributors publicly complain about:

- The distributors' federation (AICPDF) said about Rs 50 crore of Honasa credit notes were unsettled; Honasa put pending claims at Rs 4.73 crore ([Inc42](https://inc42.com/buzz/distributors-body-flags-unsold-honasa-inventory-bpc-major-rubbishes-claims)). Same relationship, a tenfold gap.
- Tata Consumer distributors reported claims pending for over 15 months ([Storyboard18](https://storyboard18.com/amp/how-it-works/distributor-unrest-brews-at-tata-consumer-over-1000-flag-mismanagement-poor-communication-82275.htm)); a Wipro Consumer distributor said five to six months ([BQ Prime](https://www.bloombergquint.com/business/distributors-locked-in-dispute-with-wipro-consumer-over-inventory-damaged-stock)).
- Colgate distributors in Maharashtra stopped buying over unsettled credit notes ([Angel One](https://www.angelone.in/news/colgate-distributors-halt-purchases-maharashtra-may-12)).

Reconciliation and invoice extraction were the obvious picks.
Scheme claims are where the AI does the hard part (turning loosely written rules into exact logic), and the result is money someone can act on.

**What I learned from someone who files claims:** _to add after the call._

## How it works

A claim check needs files from two sides, so the app asks for them separately:

- **From the brand:** the scheme circular, the rules of the offer.
- **From the distributor's accountant:** the sales register (what was actually billed) and, if one is ready, the claim sheet they plan to file.

The circular says what should be paid; the register says what was sold; the claim sheet says what is being asked for.
ClaimBack works out the first against the second and checks the third.

1. **Circular.** Upload a PDF of any length, a photo, or pasted text. Every page is read: the PDF's text layer (pdf.js), plus a vision model's word-for-word copy of each page image, so tables inside pictures are read too. The schemes in it are listed with their pages; pick one.
2. **Check the rule.** Two different models read that scheme into a rule card. Code checks every value against the pages, rejects what it cannot cite, and flags anything unclear or read differently. A person settles each flag and approves.
3. **Sales register.** Upload the item-wise export from Tally or the billing software (Excel or CSV), and optionally the claim already prepared.
4. **Result.** Plain code works out every rupee per invoice or retailer, with a sentence saying how, and shows what was missed and what the brand will reject. Download the claim file with its evidence.

## Provable, not probable

The AI only reads words; it never does arithmetic, and no number from the register passes through it.
Every value on the rule card carries a quote, and code (not the model) checks it:

- **The quote must be on the page, word for word.** Code finds the page; the screen shows "Quoted, p. 4" with the passage highlighted and a link to that page of the PDF.
- **The numbers must be in their own quote.** A slab paying Rs 50 per piece must quote words containing 50.
- **It must come from its own scheme.** A slide often holds several schemes; code divides each page between them, and a rate quoted from the neighbouring scheme's part is rejected.
- **Anything that fails is rejected**, shown with the reason, and used only if a person types it in.

On top of that: a second model reads separately and every difference is shown; the circular's own worked example is recomputed; unclear values become questions, not guesses; nothing is calculated until a person approves.

## Tested on real circulars

Two public scheme booklets from two companies, each scored against an answer key made separately (a separate Claude agent listed every scheme from the page images):

| | [Havells deck](https://havellspowerplus.havells.com/NotificationUpload/303_flashAttachment.pdf), 49 pages, tables are pictures | [Goldmedal booklet](https://erp.goldmedalindia.in/Download?contentDispositionType=0&filename=7860f343-a72b-4201-bc51-17a03f52707f.pdf&path=schemefiles%2F7860f343-a72b-4201-bc51-17a03f52707f.pdf), 44 pages, text tables |
|---|---|---|
| Schemes found | 57 of 60 | 88 of 94 (the 6 missed are price lists) |
| Calculable schemes found | 47 of 49 | 80 of 80 |
| Slabs kept that are right | 88 of 88 | 221 of 221 |
| Values rejected for no citation | 23 | 61 |
| Whole document, every scheme | 121 s, about Rs 32 | 192 s, about Rs 47 |

For the real booklets only the circular is uploaded: there is no real sales register to go with them (that would be a distributor's private data), so they show the reading and citation side, not the money side.
The booklets are not in this repo; `pnpm real-pdf path/to/file.pdf` runs the same path on any PDF and prints every value with its page and every rejection.

**Messy and wrong inputs.** Ten made-up circulars with an answer key: a Hinglish WhatsApp message and its screenshot, missing dates, conflicting end dates, a price list, a display payment, a bundle offer.
A 356-line sales register with text dates, lakh-style amounts, a totals row and returns; a filed claim sheet with 16 planted mistakes.
Over 3 runs: **0 confident wrong answers in 33 readings**, every total right to the paisa (18 of 18), every filed-claim verdict right (54 of 54).
Wrong files (a register as the circular, an empty or damaged file) get a clear message and no number.

## Choices and why

| Choice | Why |
|---|---|
| Next.js and TypeScript, one app | One language for the screens and the API; deploys in one step. |
| No agent framework | The steps never change, so a fixed pipeline with a few model calls is cheaper, faster and testable. |
| DeepSeek V4 Pro reads the rule card, through OpenRouter | A strong model where a mistake costs money; pinned snapshot; OpenRouter reports the cost of every call. |
| DeepSeek V4.1 Flash for the second reading, the scheme list, page copies and column mapping | Very cheap, reads images, and a second model gives an independent reading. |
| Thinking off, JSON mode, Zod validation | Measured 2 to 6 s per reading instead of 20 to 90 s, with the same answers; Zod rejects any malformed answer. |
| pdf.js plus page images, not LlamaParse or pdfplumber | Runs inside the app, free, and the circular goes nowhere. pdfplumber cannot read tables that are pictures and adds Python; LlamaParse is a paid third party that would receive the circular. |
| Code does the money | The same answer every time, covered by 67 unit tests. |
| No database | Files are read for one check and not stored. |

**Honest tradeoff on the two readers.**
Today both readers come from one model family (DeepSeek), so they can make the same mistake together; the citation checks do not depend on that, but a second opinion from a different family would be stronger.
Every model is an environment variable, so pairing, for example, a DeepSeek reader with a Claude, Gemini or Qwen reader is a configuration change, not a code change.
Which pair works best is an open question I have not tested yet: the next step is to run the same answer keys (`pnpm eval` and `pnpm real-pdf`) across a few pairs and pick on accuracy, cost and speed.

## Cost per request (measured)

OpenRouter's reported cost, averaged over real runs:

| Step | Model | Tokens in / out | US$ | Time |
|---|---|---|---|---|
| Read a scheme into a rule card | DeepSeek V4 Pro | 3,500 / 690 | 0.0041 | 6 s |
| Second reading | DeepSeek V4.1 Flash | 3,500 / 540 | 0.0004 | 4 s |
| List the schemes (per 6 pages) | DeepSeek V4.1 Flash | 2,400 / 1,090 | 0.0006 | 7 s |
| Copy one PDF page from its image | DeepSeek V4.1 Flash | 860 / 240 | 0.0002 | 3 s |
| Map the register's columns | DeepSeek V4.1 Flash | 2,940 / 80 | 0.0007 | 2 s |

A full check on a one-page circular (circular, register and filed claim) costs about US$0.007 (Rs 0.60) and takes about 7 seconds.
A 49-page deck costs about Rs 1.20 to read and list, then under Rs 0.50 per scheme checked.
The register is read by code, so its size does not change the cost.

## Run it (under 5 minutes)

Needs Node 22 or newer and pnpm (`corepack enable`).

```bash
pnpm install
cp .env.example .env.local   # put your OpenRouter key after OPENROUTER_API_KEY=
pnpm dev
```

Open http://localhost:3000 and click **Try with sample data**.
`pnpm test` runs the unit tests, `pnpm eval` scores the AI steps against the answer key (a few US cents), `pnpm real-pdf file.pdf` runs any real circular.

## What I cut

- One file per slot: one circular, one register, one claim sheet. A single WhatsApp message (pasted or as a screenshot) works as a circular, but a whole WhatsApp chat export, an email thread or a folder of mixed files is not accepted yet.
- No Tally connection, login, history or monthly batch; files in, files out, one scheme at a time.
- Display payments, bundles across products, price drops and damage claims are flagged, not calculated.
- Nothing is sent to the brand automatically.
- The hosted demo takes uploads up to 4 MB (Vercel's request limit); run it locally for bigger files (`.env.example`).

## Failure modes I know about

- **Both models misread a rule the same way, with a real quote.** The citation passes; only the worked-example check or the person reading the highlighted passage catches it.
- **A page copied wrongly from its image.** Citations prove the words are in the copy, not in the picture; every PDF page links to the original.
- **Table values whose cells are not side by side** must be quoted in parts; when a reading does not, the value is rejected and the person types it in.
- **The scheme list varies a little between runs** (92% to 95% of schemes found on the Havells deck); a missed scheme cannot be picked.
- **Product names written very differently** from the register are not matched automatically; the person ticks them.
- **Months without a year** ("Sep") leave the dates empty for the person to enter.
- **Model service down or slow:** a clear error, nothing half-calculated.

## Time log

**My own time: about 2 to 2.5 hours.** I chose the problem, made the architecture and design decisions, and checked the results; AI coding agents (Claude Code) wrote the code from those decisions.
The timestamps are wall-clock and include the agents' working time.
Monday 7 December 2026: started 13:36; first working version end to end at 20:56 (paused 14:04 to 20:18 waiting for an API key); long circulars with page citations by 22:20; final version 23:05; recording on Tuesday 8 December.
Details in [TIMELOG.md](TIMELOG.md).

## Next

- **One upload for everything.** Drop in the month's dump (WhatsApp chat exports, email attachments, PDFs, spreadsheets); ClaimBack sorts each file (circular, register, claim sheet, something else), extracts each the right way, and matches circulars to the sales they cover.
- **Pick the best pair of readers** by trialling model combinations from different families on the same answer keys.
- **The brand's side:** one claims desk checking claims from hundreds of distributors with the same evidence.
- A Tally connection, a monthly batch, and reading PDFs in the browser to remove the upload limit.

All sample companies, people and numbers are made up.
