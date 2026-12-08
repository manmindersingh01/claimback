# Time log

All times IST, Monday 7 December 2026 unless noted.
Build time is self-reported; this file is written as the work happens, not afterwards.
My own hands-on time was about 2 to 2.5 hours: the problem, the architecture, the design decisions and checking results. AI coding agents (Claude Code) wrote the code. The rows below are wall-clock, so they include the agents' working time.

| Time | What |
|---|---|
| 12:30 | Read the brief. I had missed Vivek's email; he called and moved the due time to Tuesday 8 December, morning. |
| 12:30 - 13:30 | Problem selection. First pick was ledger reconciliation; dropped it as too obvious. Researched public distributor complaints and picked scheme-claim checking (ClaimBack). |
| 13:36 | Build start: scaffolded Next.js 16.5 + TypeScript repo. |
| 13:36 - 13:47 | Rule types, claim engine, comparison of filed claims. 22 unit tests with hand-worked numbers pass at 13:46. |
| 13:47 - 13:53 | Sample data generator: 10 circulars (PDF, email text, Hinglish WhatsApp text and screenshot), a messy 356-line sales register, a filed claim sheet with 14 planted mistakes, and the answer key. |
| 13:53 - 14:03 | AI layer (circular read by two models, quote checks, column mapper), the three-step UI with approval and results, the eval script. Error paths checked in the browser. Waiting on an API key to run the AI steps. |
| 14:04 - 20:18 | Paused, waiting on an API key. Not build time. |
| 20:19 - 20:21 | Switched the AI calls from the Anthropic API to OpenRouter with DeepSeek models (V4 Pro reads circulars; V4.1 Flash gives the second reading, maps columns and transcribes images). Only one file talks to the model, so the switch touched that file plus labels. Tests and lint still clean. |
| 20:22 | Moved the project from the Dev drive to ~/Desktop/claimback and reinstalled dependencies. |
| 20:23 - 20:30 | Started a separate Claude Code session to verify everything independently (it writes `VERIFICATION.md` and fixed 3 small bugs with tests). Collected UI references. |
| 20:38 | Got the OpenRouter key and the UI direction: Wise's visual style. |
| 20:38 - 20:59 | Rebuilt the UI in Wise's visual style (colours, type and shapes measured from wise.com) as a 5-step flow, with a side-by-side review screen that highlights each quoted sentence of the circular. |
| 20:46 - 20:55 | First real AI runs were far too slow: 60 to 120 s per circular, and Flash with thinking on sometimes ran to its token limit. Timed 9 model and setting combinations on the real prompt; switched to thinking off and JSON mode (2 to 6 s per reading, same answers on 6 samples). |
| 20:56 | **First working version**: sample run end to end in the browser with real AI. Result matched the answer key exactly (Rs 42,029.51 on 50 invoices, all 16 planted mistakes found). |
| 20:58 - 21:01 | New UI made the main page; phone-width layout and passcode fixes; measured cost per step. |
| 20:24 - 21:10 | Verification session (see `VERIFICATION.md`): clean-copy setup, every sample in the browser, bad inputs, passcode, export, two 3-run evals (0 confident wrong before and after; totals right 13 of 18 before, 18 of 18 after). Fixed 9 bugs (8 with tests), 3 of them wrong totals: "Rs 4 per unit" read as flat, a cannot-calculate display payment still paid, and an outlet limit no register line meets. |
| 21:20 - 21:24 | Fixed the two findings the verifier left open (a time budget on every model call, narrower scheme conditions); committed; pushed to a private GitHub repo; deployed to Vercel with the key and a demo passcode as encrypted production variables; checked the live page, the samples, and that the AI calls refuse to run without the passcode. |
| 21:26 | Made the GitHub repo public. |
| 21:31 - 21:36 | Asked to test on a real, long circular. Found Havells' monthly dealer scheme decks on its public dealer portal (4 PDFs, 23 to 49 pages) and picked the 49-page September deck. Baseline: the app read it as one circular, found only the first scheme, and could not see the tables, which are pictures. |
| 21:36 - 21:47 | Long-document path: every page's pdf.js text layer plus a vision copy of the rendered page; overlapping 6-page windows to list schemes, with each heading checked on its page; one scheme read from its own pages; page citations computed by code; values without a citation rejected. In parallel, a separate Claude agent built an answer key of 60 schemes from the page images. |
| 21:47 - 21:58 | Scored against the key (57 of 60 found). Fixed what the scoring showed: numbers must be in their own quote, slabs paying nothing are rejected, product names cited word by word, a model answer with an unknown "counted per" no longer fails the whole read, the scheme list was splitting too finely (226 entries, now about 94). New flags for rows with several amounts and slabs over the same range. 48 tests pass. |
| 22:04 - 22:20 | Live demo in the browser: sample end to end, then the 49-page deck (read in about 50 s, 92 schemes), Rope Light (p. 4) and EWA Festive Bonanza (p. 13, slabs rejected). Fixed two screen issues seen on the way: a clicked rule's passage stayed off screen on narrow windows, and a blank line under each page heading. README updated. |
| 22:25 - 23:05 | Made every input go through the scheme list, divided shared pages between schemes, and rejected rates quoted from a neighbouring scheme (the borrowed-slab bug). Fixed number parsing ("Rs.4,00,000"), free goods, and added flags for slab gaps and shifted rows. Tested on a second company's 44-page booklet. An independent review found 4 bugs in the new code; all fixed with tests. |
| Tue 8 Dec 11:13 - 11:25 | Recorded the voice-over; the screen walkthrough was captured from the running app and cut to it. Final. |
