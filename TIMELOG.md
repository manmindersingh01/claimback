# Time log

All times IST, Monday 7 December 2026 unless noted.
Build time is self-reported; this file is written as the work happens, not afterwards.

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
