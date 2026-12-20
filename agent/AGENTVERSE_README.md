# ProcureMate Quote Review Agent

A procurement specialist agent for ASI:One. It compares a previous and a current supplier quote, identifies unit-price changes and cost differences, and prepares evidence-based review notes for purchasing teams.

**Numbers are calculated by application logic; a language model never does the arithmetic.** If a value is not stated in the documents, the agent says so instead of estimating.

## 1. What the agent does

- Compares two quotes from the same supplier: line by line, plus commercial terms.
- Calculates unit-price changes, amount changes, both totals, and a **same-scope (like-for-like) price effect** so a smaller scope is not mistaken for a price cut.
- Compares freight, advance payment, early-payment discount, late-delivery penalty, penalty cap, warranty, price validity and lead time against the buyer's own thresholds.
- Checks the supplier's arithmetic: stated line amount and stated total against quantity × unit price.
- Returns risk flags (severity + quantified impact), negotiation points, a purchase-order summary and a supplier clarification draft.
- Never approves a purchase, selects a supplier or sends a message.

## 2. Input format

The agent accepts two quote objects as JSON in the chat message:

```json
{
  "previous": {
    "quoteId": "Q-2026-014",
    "vendor": "Meridian Industrial Supply",
    "issuedAt": "2026-06-12",
    "currency": "USD",
    "lines": [
      { "sku": "TL-450", "description": "Precision torque wrench", "unit": "ea", "quantity": 24, "unitPrice": 385 }
    ],
    "terms": {
      "incoterms": "DAP",
      "paymentDays": 30,
      "advancePaymentPct": 0,
      "earlyPaymentDiscountPct": 2,
      "lateDeliveryPenaltyPctPerWeek": 0.5,
      "lateDeliveryPenaltyCapPct": 10,
      "warrantyMonths": 24,
      "priceValidityDays": 90,
      "leadTimeDays": 45,
      "freightIncluded": true
    },
    "statedTotal": 19872
  },
  "current": { "...": "the same fields for the revised quote" },
  "policy": { "maxUnitPriceIncreasePct": 3, "maxLikeForLikeIncreasePct": 2 },
  "buyer": { "company": "Cobalt Manufacturing", "senderName": "Jordan Ellis", "senderTitle": "Procurement Manager" }
}
```

`policy` and `buyer` are optional. `policy` holds the buyer's review thresholds; `buyer` is used only for the draft signature and reply date. Supported input is structured quote data — document files (PDF, XLSX, HWP) are handled in the ProcureMate web app, not in chat.

Typing `sample` reviews two built-in synthetic quotes.

## 3. What it compares

| Area | Items |
| --- | --- |
| Price | Unit price per line, unit-price %, amount per line, current total, previous total |
| Scope | New lines, removed lines, quantity changes, same-scope baseline |
| Data quality | Stated line amount vs quantity × unit price, stated total vs line-item total, unstated terms |
| Commercial terms | Freight, advance payment, early-payment discount, late-delivery penalty, penalty cap, warranty, price validity, lead time, Incoterms |

## 4. How the numbers are produced

1. The agent sends the two quotes to `POST /api/compare` on the ProcureMate web app.
2. `lib/quote/compare.ts` (TypeScript, deterministic) matches lines by SKU or description and calculates every value: deltas, percentages, totals, the same-scope baseline, and term differences.
3. Flags are raised from those calculated values against the buyer's thresholds. Each flag carries the previous value, the current value and the formula.
4. The agent copies those values into a fixed reply template and adds the review link.

The result includes a run fingerprint (`determinismHash`): identical input produces an identical review.

## 5. Example

```
You: sample

Agent: Meridian Industrial Supply — Q-2026-041 vs Q-2026-014
       Total USD 19,590.00 (−USD 282.00, −1.4% vs Q-2026-014)
       Same-scope price effect +USD 900.00 (+4.8%); scope change −USD 1,182.00
       Flags: 9 high · 4 medium · 2 low · 1 info
       1. [HIGH] Advance payment introduced or increased
       2. [HIGH] Like-for-like cost up 4.8%
       ...
       Top ask: Ask to remove the advance payment or replace it with payment against shipping documents.
       Full review: http://localhost:3000/review?sample=1
```

Follow-up messages: `email` (supplier draft), `flags` (all flagged items), `terms` (term table).

## 6. Limits and human control

- Structured quote data only; no OCR, no spreadsheet ingestion in the agent.
- One currency per comparison; no exchange-rate conversion.
- No purchase approval, supplier ranking, forecasting or automatic email.
- The review measures differences against the buyer's own thresholds. It is not a legal opinion.
- Every reply states that no purchase order was approved and no message was sent.

## 7. Web app and demo

- Web app: the review screen linked in every reply (`/review`), sample review at `/review?sample=1`.
- 60-second demo script and the architecture diagram are in the repository `README.md`.
