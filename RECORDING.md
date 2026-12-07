# Recording script (2 to 3 minutes)

Record the browser at 1280 px wide, with the app at http://localhost:3000 (or the live link).
Speak plainly; the times are a guide.

## 0:00 to 0:30, the problem

Show the first screen.

"Distributors pass scheme discounts to retailers on the invoice and claim them back from the brand.
The rules arrive as PDFs and WhatsApp forwards, and the claim is worked out by hand in Excel.
Claims are missed, filed at the wrong slab, or rejected, and they take months to settle.
When distributors' federation said Rs 50 crore of Honasa credit notes were unsettled, Honasa said Rs 4.73 crore.
ClaimBack checks a claim against the circular, line by line, before it is filed."

## 0:30 to 1:45, the product on realistic input

Click **Try with sample data**.
It reads the Winter Care circular (PDF), the 356-line November sales register and the claim sheet a clerk already filed.

On **Check the rule**:
"Two different models read the circular separately.
Every rule has to quote the circular word for word, and code checks that the quote is really there."
Click **Scheme period**, then **Slab 2**, and show the highlight moving on the left.
"The circular's own worked example, Rs 460.80, comes out the same, so I can trust this reading."
Scroll to **Products**: "The combo pack is excluded because the circular says so."
Click **Approve and work out the claim**.

On **Result**:
"The scheme gives Rs 42,029.51 on 50 invoices.
The clerk claimed Rs 40,441.67, but Rs 4,688.64 was missed, and Rs 3,100.80 will be rejected."
Open one row of each kind: a missed invoice, a wrong slab, a combo pack wrongly included, a duplicate.
"Every number is worked out by plain code from the approved rule, with a sentence saying how."
Click **Download the claim file** and show the Excel briefly.
Point at the cost line: "This whole check cost about half a rupee."

## 1:45 to 2:30, one bad input

Go back to step 1, **Use a different circular**, **Show all samples**, pick **Body Lotion 400ml: conflicting end dates**.
"This circular says 30 November in one place and 25 November in another."
Continue to **Check the rule**: the question is listed, and the approve button is locked.
"It does not guess.
It asks, and nothing is calculated until a person settles it."
Optionally also show **Price revision letter**: "Not a trade scheme, so there is nothing to claim."

## 2:30 to 2:50, close

"Built in about a day with Next.js, DeepSeek models through OpenRouter, and plain TypeScript for the money.
The README has the time log, measured cost per step, the accuracy results and the failure modes I know about."
