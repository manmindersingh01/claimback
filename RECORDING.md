# Recording script (2 to 3 minutes)

The brief asks for three things: the problem, the product working on realistic input, and one bad input.
Record the browser window at about 1280 px wide, with your own voice.
Run the app locally (`pnpm dev`, then http://localhost:3000), so the real 49-page deck is in the sample list and no passcode is needed.
The real deck is listed only on your machine; anyone else downloads it from the link in the README and uploads it.
Speak plainly; the times are a guide.

Before recording:

- Do one full dry run, so the server is warm and you know where every button is.
- Close other tabs and notifications.

## 0:00 to 0:25, the problem

Show the first screen.

"Distributors give retailers the brand's scheme discounts on the invoice, then claim the money back from the brand.
The rules arrive as PDFs, slide decks and WhatsApp forwards, and the claim is worked out by hand in Excel.
Claims are missed, filed at the wrong slab, or rejected, and they take months to settle.
That is money the distributor has lent the brand on credit without agreeing to it."
If you spoke to someone who files claims, add one line of what they told you here.

## 0:25 to 1:20, the product on realistic input

Click **Try with sample data**.
"It reads the scheme circular, a messy 356-line sales register exported from billing software, and the claim sheet a clerk already filed."

On **Check the rule**:
"Two different models read the circular separately.
Every rule has to quote the circular word for word, and code checks that the quote is really there."
Click **Slab 2** and show the highlight on the left.
"The circular's own worked example, Rs 460.80, comes out the same."
Click **Approve and work out the claim**.

On **Result**:
"The scheme gives Rs 42,029.51 on 50 invoices.
The clerk claimed Rs 40,441.67: Rs 4,688.64 was missed, and Rs 3,100.80 would be rejected."
Open one missed row and one rejected row.
"Every rupee is worked out by plain code from the rule a person approved, with a sentence saying how.
This whole check cost about half a rupee."

## 1:20 to 2:15, a real 49-page scheme deck

Click **Circular** in the steps, **Use a different circular**, and pick **Real circular: Havells September schemes (49 pages, public)**.
Talk while it reads, about 50 seconds:
"This is a real, public dealer scheme deck: 49 pages, about 60 schemes, and most tables are pictures.
Every page is turned into an image and a cheap vision model copies it.
The PDF's own text is kept as a second source.
Then the schemes are found six pages at a time, and code checks each scheme's heading is really on its page."

On the scheme list:
"About a hundred schemes, each with its page, in the deck's own order."
Open **Rope Light Primary Scheme** (p. 4), **Continue**, **Use the sample sales register**, **Continue**, **Skip this step**.
"Each value says which page it was quoted from, and I can open that page of the PDF."
Point at one item under **Check these** (in the dry run, pick a scheme that has a "Rejected" item or a flag, and note it).
"Anything it cannot cite to a page is rejected and shown to me, with the reason.
Slides often hold several schemes, so each page is divided between them, and a rate quoted from the scheme next door is rejected too."

## 2:15 to 2:40, one bad input

Click **Circular**, **Use a different circular**, **Show all samples**, and pick **Body Lotion 400ml: conflicting end dates**.
"This circular contradicts itself: the letter says the scheme ends on 30 November, the table says 25 November."
Continue to **Check the rule**: the conflict is listed under "Check these", and the approve button is locked.
"It does not pick one.
It asks, and nothing is calculated until a person settles it."
If you have time, also pick **Price revision letter (not a scheme)**: "A price list, not a scheme, so there is nothing to claim."

## 2:40 to 2:55, close

"Built in about a day with Next.js, DeepSeek models through OpenRouter, and plain TypeScript for the money.
The README has the time log, the measured cost of each step, accuracy on the samples and on the real deck, and the failure modes I know about."
