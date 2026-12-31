# ProcureMate Agent — Supplier Quote Review

[![첫선 Verified Debut](https://cheotseon.com/expo/verified/entry-myb3d0ax-69xhe.svg)](https://cheotseon.com/expo/cert/CS-R1-E1575)

**Compare supplier quotes, catch price changes, and prepare an evidence-backed review before you approve a purchase.**

Submission for **Merry Shipmas 2026** · Fetch.ai main challenge — *Get Your Agent Hired*.
Built on the existing ProcureMate quote-comparison prototype. The Fetch.ai agent integration, the English review workflow and the quote-level comparison layer are new in this build; the calculation core is reused (see [What is new and what is reused](#what-is-new-and-what-is-reused)).

**Live links (Merry Shipmas submission, 2026-12-20)**

- Web app (public HTTPS): https://merry-shipmas-procuremate.vercel.app — sample review: `/review?sample=1`
- Source: https://github.com/antjs2109-make/procuremate-agent
- Agentverse agent: **ProcureMate Quote Review** `@procuremate-quote-re` — https://agentverse.ai/agents/details/agent1qgva5vl8n7ntdk72cytumvfmtl4yhuv9pac4pj888n5nmjyzz6pejgjm49l

**v2 (from peer feedback on v1):** added a **Messy real-world sample** toggle on `/review` — a quote re-typed from a supplier email with missing SKUs, a VAT line added, a stated-amount error, and most terms, validity and stated total missing (served by `POST /api/compare {"sample": true, "variant": "messy"}`); and an input/confidence note on `/review` stating that the input is structured JSON (no OCR/extraction) and unstated fields are reported as “not stated”.

---

## At a glance

| | |
|---|---|
| **Live app** | https://merry-shipmas-procuremate.vercel.app — open `/review?sample=1` for a full review with no login |
| **What it is** | a deterministic supplier-quote review agent: compares a previous and a current quote, separates a **same-scope price increase** from a smaller scope, checks the supplier's arithmetic, flags commercial-term risks, and drafts the clarification e-mail |
| **Why it can be trusted** | every number is calculated in code (`lib/quote/compare.ts`); the same input always returns the same fingerprint (`89d6177bca01` for the sample); an LLM, if enabled, may only rephrase text that is already complete |
| **Tested** | **188 automated tests** (92 TypeScript · 47 Python agent · 49 Future AGI adapter) + **15/15 live smoke checks** — see [`docs/RESULTS.md`](docs/RESULTS.md) |
| **Security & privacy** | no accounts, no database, no stored request bodies, no PII — [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md) · [`docs/PII_AUDIT.md`](docs/PII_AUDIT.md) (0 findings) |
| **Interfaces** | web workbench · `POST /api/compare` JSON API · Fetch.ai uAgent (Agent Chat Protocol 0.3.0) on Agentverse / ASI:One |
| **License** | MIT · [`LICENSE`](LICENSE) |

### Reviewer's 3-click tour

1. **Open the result:** https://merry-shipmas-procuremate.vercel.app/review?sample=1 — total **USD 19,590** (−1.4 %),
   but **+4.8 % on the same scope**; 9 HIGH / 4 MEDIUM / 2 LOW / 1 INFO flags; the supplier's own arithmetic error
   (stated 1,630 vs 36 × 42.50 = 1,530) is flagged; the draft is labelled *not sent*.
2. **See the messy real case:** on `/review`, press **Messy real-world sample** — missing SKUs, a VAT line, a
   stated-amount error, terms missing → reported as “not stated”, never invented.
3. **Call the API yourself** (no key):
   ```bash
   curl -s -X POST https://merry-shipmas-procuremate.vercel.app/api/compare \
     -H 'content-type: application/json' -d '{"sample":true}' | head -c 600
   ```

### Documentation index

| Document | What it answers |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | components, request flow, calculation model, flag catalogue, agent layer, optional Future AGI adapter |
| [`docs/RESULTS.md`](docs/RESULTS.md) | measured results: live smoke, 188 tests, sample numbers, Future AGI baseline-vs-guarded table, how to reproduce |
| [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md) | attack surface, controls, findings (none High/Medium), residual risks, OWASP-style mapping |
| [`docs/PII_AUDIT.md`](docs/PII_AUDIT.md) | reproducible PII/secret audit over all tracked files → **0 findings** (synthetic `.example` fixtures only) |
| [`docs/pii_audit.json`](docs/pii_audit.json) | machine-readable audit report |
| [`DEMO_SCRIPT_60S.md`](DEMO_SCRIPT_60S.md) · [`SUBMISSION_FORM.md`](SUBMISSION_FORM.md) | 60-second demo walkthrough · Merry Shipmas submission text |

---

## What it does

Procurement teams receive a revised supplier quote and have to work out what changed before signing. ProcureMate compares the previous and the current quote and shows:

- **Line by line**: unit price, quantity, amount, and the change in each.
- **Two totals**: the headline total, and a **same-scope (like-for-like) price effect** so a smaller scope is not mistaken for a price cut.
- **Commercial terms**: freight, advance payment, early-payment discount, late-delivery penalty, penalty cap, warranty, price validity, lead time, Incoterms.
- **The supplier's own arithmetic**: a stated line amount or total that does not match quantity × unit price.
- **The output a buyer needs next**: risk flags with severity and quantified impact, negotiation points, a purchase-order summary, and a supplier clarification draft.

Every figure is calculated by application logic. The agent explains the result; it never estimates a price, a total or a penalty.

The tool does **not** approve purchases, choose suppliers, or send messages. The decision stays with the buyer.

---

## Quick start

```bash
npm install
npm run dev          # http://localhost:3000
```

- `/` — landing page
- `/review?sample=1` — the full sample review (synthetic quotes, safe to share)
- `/agent` — how the Fetch.ai agent is wired

```bash
npm test             # 92 unit tests (engine + quote layer)
npm run build        # production build + type check
npm run start        # serve the production build
npm run smoke        # API and page checks against a running server
```

The Python agent:

```bash
cd agent
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env                       # set AGENT_SEED
pytest -q                                  # 47 unit tests, no network
python preview.py "sample" --follow-up email   # prints the agent's replies (API must be running)
python procuremate_agent.py                # starts the uAgent with ACP
```

---

## Architecture

```
ASI:One chat
    │  ACP ChatMessage (Agent Chat Protocol 0.3.0)
    ▼
ProcureMate uAgent  ·  agent/procuremate_agent.py  (Python, uagents)
    │  POST /api/compare  { previous, current, policy?, buyer? }
    ▼
Next.js API route  ·  app/api/compare/route.ts
    │  validation (lib/quote/validate.ts)
    ▼
Deterministic comparison engine  ·  lib/quote/compare.ts
    ├─ line matching by SKU / description  → unit-price and amount deltas
    ├─ totals                              → headline + same-scope baseline
    ├─ commercial terms                    → field-by-field change + threshold
    ├─ supplier arithmetic                 → stated vs computed
    └─ flags, negotiation points, PO summary, supplier draft
    ▼
Evidence-backed result (JSON)
    ├─ agent reply: headline, top flags, negotiation point, review link
    └─ web review: tables, evidence per flag, copyable draft
```

```mermaid
flowchart LR
    A[ASI:One<br/>natural-language request] -->|ACP ChatMessage| B[ProcureMate uAgent<br/>uagents · ACP 0.3.0]
    B -->|POST /api/compare| C[Next.js route]
    C --> D[Validation]
    D --> E[Deterministic comparison engine<br/>lib/quote/compare.ts]
    E --> F[Evidence-backed result]
    F --> G[Agent reply]
    F --> H[Web review<br/>tables · flags · draft]
```

A hosted agent or a locally running agent both call the same API. If the API is unreachable, the agent says so and returns no numbers.

---

## What is new and what is reused

Judges score the progress made during the event, so the split is stated explicitly.

| Area | Status | Where |
| --- | --- | --- |
| Contract/quote evaluation engine: deterministic calculations, formula strings, determinism hash | **Reused** — built before Merry Shipmas | `lib/engine/calc.ts` (`pctChange`, `stableHash`), `lib/engine/evaluate.ts` |
| Existing Korean contract-review product (contract clauses, 15 rules, Korean email draft, original UI) | **Reused and untouched** — lives in the original project folder, not modified here | not shipped in this build's routes |
| English quote-level comparison: line matching, same-scope baseline, term comparison, supplier arithmetic check, risk flags, negotiation points, PO summary | **New** in this build | `lib/quote/compare.ts` |
| English sample dataset (two synthetic quotes) | **New** | `lib/quote/samples.ts` |
| English web workflow: landing, review workbench, results, evidence, copyable draft | **New** | `app/`, `components/` |
| `/api/compare` comparison API (validation, error codes, CORS, rate limit) | **New** | `app/api/compare/route.ts` |
| Fetch.ai uAgent with Agent Chat Protocol: message parsing, API client, reply renderer, optional guarded LLM polish, session storage | **New** | `agent/` |
| Agentverse profile copy and README | **New (prepared, not yet published)** | `agent/AGENTVERSE_README.md` |

The Korean product's rule engine and its 62 tests are still part of the repository and still pass; the new quote layer imports the same calculation primitives (`pctChange`, `stableHash`) rather than re-implementing them.

---

## Repository map

```
app/
  api/compare/route.ts        comparison API (POST JSON, GET schema)
  page.tsx                    landing page
  review/page.tsx             review workflow
  agent/page.tsx              agent explanation and deployment status
  layout.tsx, globals.css     shared shell and design system
components/
  ReviewWorkbench.tsx         input: sample / messy sample / paste JSON / upload .json
  ComparisonView.tsx          totals, "why the total moved", line table,
                              flags with evidence, terms, negotiation, PO summary, draft
lib/
  engine/                     reused deterministic engine (+ its 62 tests)
  quote/
    types.ts                  quote, terms, result and flag types
    validate.ts               request validation and error codes
    compare.ts                the comparison itself (all arithmetic)
    email.ts                  supplier clarification draft
    samples.ts                synthetic sample quotes
    format.ts                 money / percent / date formatting
    __tests__/                30 tests for the new layer
agent/
  procuremate_agent.py        uAgent + ACP handlers
  service.py                  conversation logic (runtime-independent)
  message_parser.py           JSON extraction and intent routing
  quote_client.py             HTTP client for /api/compare
  renderer.py                 reply composition (fixed templates)
  llm_narrative.py            optional polish with a number guard
  config.py                   environment settings
  tests/                      47 pytest tests + a real API result fixture
  AGENTVERSE_README.md        agent profile README
  .env.example
future_agi/                   optional Future AGI adapter (Guard · Observe · Evaluate · Simulate)
  guard_wrapper.py            pre-display checks: 7 violation codes (arithmetic, tax, claim, currency, fees, MOQ, contract)
  observe_tracer.py           latency / token / guard traces → JSONL
  eval_suite.py               factuality, arithmetic accuracy, risk recall, false-positive rate
  simulate_runner.py          baseline vs guarded over data/synthetic_quotes_30.json
  config.py                   ENABLE_FUTURE_AGI=false by default
tests/
  test_future_agi_adapter.py  49 pytest tests for the adapter
data/
  synthetic_quotes_30.json    30 labeled cases in 6 categories (used by the adapter)
  demo/                       reused Korean contract demo data
scripts/
  smoke.mjs                   live API + page smoke test (15 checks)
  pii_audit.py                PII / secret audit over tracked files
docs/
  ARCHITECTURE.md · RESULTS.md · SECURITY_REVIEW.md · PII_AUDIT.md · pii_audit.json
```

---

## How the numbers are produced

All amounts are computed in `lib/quote/compare.ts`:

- **Line amount** = `round2(quantity × unitPrice)` — the quote's own extended amount is kept separately for the arithmetic check.
- **Unit-price change** = `(current − previous) ÷ previous`, using the engine's `pctChange`. Division by zero returns "not comparable", never a guess.
- **Headline total** = sum of current line amounts; **headline change** = current total − previous total.
- **Same-scope baseline** = current quantities priced at previous unit prices (a line that did not exist before is priced at its own current amount, so its effect stays attributable).
- **Price effect** = current total − same-scope baseline. **Scope effect** = same-scope baseline − previous total. The two always add up to the headline change.
- **Term impact** where it is derivable without assumptions: advance payment × order value, lost early-payment discount × order value, penalty cap × order value.
- **Determinism fingerprint** = `stableHash` over the inputs, the calculated values and the flag list. The same request returns the same fingerprint.

A value that the documents do not state is reported as **not stated** and is never substituted.

### Checks (flag codes)

| Code | Severity | What it catches |
| --- | --- | --- |
| `UNIT_PRICE_INCREASE` | HIGH above threshold, LOW inside | Unit price rose on an existing line |
| `LIKE_FOR_LIKE_INCREASE` | HIGH | Same scope costs more than the buyer's threshold |
| `HEADLINE_TOTAL_MISLEADING` | MEDIUM | Total fell while prices rose (scope reduction) |
| `NEW_LINE_ITEM` | MEDIUM / LOW | A charge that was not on the previous quote |
| `LINE_REMOVED` | LOW | Scope removed — where a "saving" may come from |
| `QUANTITY_CHANGED` | INFO | Quantity moved at the same unit price |
| `LINE_ARITHMETIC_MISMATCH` | HIGH | Stated line amount ≠ quantity × unit price |
| `STATED_TOTAL_MISMATCH` | MEDIUM | Stated total ≠ sum of line items |
| `ADVANCE_PAYMENT_REQUIRED` | HIGH / MEDIUM | Prepayment introduced or increased |
| `LATE_PENALTY_WEAKENED` | HIGH / MEDIUM | Penalty removed or reduced below the buyer minimum |
| `PENALTY_CAP_REDUCED` | HIGH / MEDIUM | Lower maximum compensation |
| `WARRANTY_SHORTENED` | HIGH / MEDIUM | Shorter coverage |
| `PRICE_VALIDITY_SHORTENED` | MEDIUM / LOW | Less time to approve at these prices |
| `FREIGHT_NOT_INCLUDED` | HIGH | Delivered cost no longer comparable |
| `EARLY_PAYMENT_DISCOUNT_REMOVED` | MEDIUM | Effective price increase |
| `LEAD_TIME_EXTENDED` | LOW | Longer delivery with weaker penalty |
| `INCOTERMS_CHANGED` | MEDIUM | Who pays carriage, insurance, duties |
| `TERMS_NOT_STATED` | LOW | Missing terms reported, not guessed |
| `VENDOR_CHANGED` | MEDIUM | Comparison across different suppliers |

---

## The agent (Fetch.ai)

- Runtime: `uagents` 0.27.0, `uagents-core` 0.4.13.
- Protocol: **Agent Chat Protocol 0.3.0** (`chat_protocol_spec`), with `ChatMessage` / `ChatAcknowledgement` handlers and `publish_manifest=True`.
- Identity: agent name `ProcureMate Quote Review Agent`, handle `@procuremate`.
- Input: `sample`, or the two quotes as JSON in the message (plain, fenced, or embedded in prose). Invalid JSON returns the exact problem, not a review.
- Follow-ups: `email`, `flags`, `terms` use the last comparison stored for that chat sender (agent storage, JSON-serialised).
- Replies are composed from fixed templates (`renderer.py`). The optional ASI-1 polish (`PROCUREMATE_LLM_NARRATIVE=1`) is rejected unless every number in the rewritten text already appears in the calculated reply.

Environment (`.env.example`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `PROCUREMATE_API_URL` | `http://localhost:3000/api/compare` | Comparison API |
| `PROCUREMATE_APP_URL` | `http://localhost:3000` | Link returned in replies |
| `AGENT_SEED` | dev seed | Agent identity — change before registering |
| `PROCUREMATE_AGENT_HANDLE` | `procuremate` | Agentverse handle |
| `PROCUREMATE_AGENT_PORT` | `8000` | Local port |
| `PROCUREMATE_AGENT_MAILBOX` | `1` | Keep the agent reachable without a public endpoint |
| `PROCUREMATE_HTTP_TIMEOUT` | `30` | API timeout, seconds |
| `PROCUREMATE_PUBLISH_MANIFEST` | `1` | Publish the protocol manifest for ASI:One |
| `PROCUREMATE_LLM_NARRATIVE` | `0` | Optional ASI-1 polish with the number guard |

Hosted agents receive `ASI1_API_KEY` and `ASI1_BASE_URL` from Agentverse; nothing is required for the deterministic path.

---

## API

`POST /api/compare`

```bash
curl -s -X POST http://localhost:3000/api/compare \
  -H 'content-type: application/json' \
  -d '{"sample": true}'
```

```json
{
  "sample": true,
  "previous": { "quoteId": "Q-2026-014", "vendor": "Meridian Industrial Supply", "currency": "USD", "lines": [ ... ], "terms": { ... } },
  "current":  { "quoteId": "Q-2026-041", "vendor": "Meridian Industrial Supply", "currency": "USD", "lines": [ ... ], "terms": { ... } },
  "policy":   { "maxUnitPriceIncreasePct": 3, "maxLikeForLikeIncreasePct": 2, "minLatePenaltyPctPerWeek": 0.5, "minLatePenaltyCapPct": 10, "maxAdvancePaymentPct": 0, "minWarrantyMonths": 24, "minPriceValidityDays": 60, "requireFreightIncluded": true },
  "buyer":    { "company": "Cobalt Manufacturing", "senderName": "Jordan Ellis", "senderTitle": "Procurement Manager", "replyDays": 7 }
}
```

The response is `{ ok: true, result }`, where `result` contains `totals`, `lines`, `terms`, `flags`, `negotiationPoints`, `poSummary`, `emailDraft`, `summary` and `meta` (engine version, `mathBy: "code"`, `determinismHash`).

`GET /api/compare` returns the accepted schema and error codes. Validation errors use specific codes and HTTP statuses:

| Code | HTTP | Meaning |
| --- | --- | --- |
| `EMPTY_INPUT`, `INVALID_JSON` | 400 | No usable body |
| `MISSING_FIELD`, `INVALID_NUMBER`, `NO_LINES`, `TOO_MANY_LINES`, `DUPLICATE_LINE`, `CURRENCY_MISMATCH` | 422 | Quote data that cannot be compared as sent |

---

## Verification (this build)

Run and observed on 2026-12-17; **re-run on 2026-12-31** (KST) — full table and commands in [`docs/RESULTS.md`](docs/RESULTS.md).

| Check | Command | Result |
| --- | --- | --- |
| TypeScript unit tests | `npm test` (`npx vitest run`) | 7 files, **92 passed** (62 reused engine + 30 new quote layer) — 2026-12-31: 92/92 |
| Type check + production build | `npm run build` | Passed; routes `/`, `/review`, `/agent`, `/api/compare` — 2026-12-31: passed |
| API smoke test (live) | `BASE_URL=https://merry-shipmas-procuremate.vercel.app npm run smoke` | **15/15 checks passed** against the live deployment — 2026-12-31 |
| Determinism | two identical sample requests | same `determinismHash` (`89d6177bca01`); messy sample `3a88b9aa999e`; timestamps differ |
| Python unit tests | `pytest -q` in `agent/` | **47 passed** (parser, renderer, HTTP client, service, LLM guard, module wiring) — 2026-12-31: 47/47 |
| Future AGI adapter tests | `pytest -q tests` | **49 passed** (offline, deterministic) — 2026-12-31: 49/49 |
| Future AGI simulate | `python -m future_agi.simulate_runner --json` | 30 cases: arithmetic accuracy 0.50 → 1.00, risk-detection recall 0 → 100 %, false positives 0 % |
| PII / secret audit | `python3 scripts/pii_audit.py` | **0 findings** over 75 tracked files — [`docs/PII_AUDIT.md`](docs/PII_AUDIT.md) |
| Python compile | `python -m compileall .` | Passed |
| Agent ↔ API integration | `python preview.py "sample" --follow-up email` | Review and draft returned from the live API |

The smoke test runs 15 checks (schema, sample comparison, determinism, three error paths, four pages) and all pass. The sample review produces: total **USD 19,590.00** (−USD 282.00, −1.4%), same-scope price effect **+USD 900.00 (+4.8%)**, **9 high / 4 medium / 2 low / 1 info** flags, and a clarification draft citing the calculated values.

---

## 60-second demo scenario

Synthetic quotes only. Numbers below match the sample output exactly.

| Time | Screen | Narration |
| --- | --- | --- |
| 0–5 s | Two supplier quotes side by side | "Supplier quotes often look similar. The important changes are easy to miss." |
| 5–12 s | ASI:One: search for ProcureMate | "Meet ProcureMate, a specialist agent for supplier quote reviews, available through Fetch.ai." |
| 12–19 s | Agent chat: "sample" | "I can compare unit prices, total costs and supported commercial terms. Let's review these two quotes." |
| 19–26 s | Open `/review?sample=1` | "The previous quote was USD 19,872.00. The revision comes in at USD 19,590.00 — two hundred and eighty-two dollars lower." |
| 26–36 s | "Why the total moved" panel | "But that is scope, not price. On the same items, prices rose USD 900 — 4.8% — because twelve maintenance kits were removed and cable quantity fell from 48 to 36." |
| 36–46 s | Line table and flags | "ProcureMate calculates every change in code, then flags what crossed the buyer's thresholds: unit prices up 5 percent, freight no longer included, a 30% advance payment, penalty halved, warranty cut to 12 months." |
| 46–54 s | Supplier arithmetic flag | "It even catches the supplier's own maths: this line says USD 1,630, but 36 times 42.50 is USD 1,530." |
| 54–60 s | Draft and agent profile | "It drafts the clarification email for you to review. ProcureMate. Review the quote. Keep the decision yours." |

---

## Agentverse profile (prepared)

| Field | Value |
| --- | --- |
| Agent name | ProcureMate Quote Review Agent |
| Suggested handle | `@procuremate` |
| Description | A procurement specialist agent that compares previous and current supplier quotes, identifies unit-price changes and cost differences, and prepares evidence-based review notes for purchasing teams. |
| Keywords | Procurement, Supplier Quotes, Quote Comparison, Price Analysis, Cost Control, Purchasing, Vendor Management, Supply Chain, Procurement Risk |

The full profile README, including input format, comparison scope, calculation method and limits, is `agent/AGENTVERSE_README.md`.

---

## Limits and human control

- **Supported input:** structured quote data (JSON) with line items and commercial terms. No OCR for scanned documents, and no XLSX/PDF ingestion in this build — document handling belongs to the web app's existing upload path, which is not part of this submission's tested surface.
- **One currency per comparison.** The API refuses a currency mismatch instead of applying an exchange rate.
- **Thresholds are the buyer's own.** The review measures differences against rules the buyer sets; it is not a legal opinion.
- **No purchase is approved, no supplier is selected and no message is sent.** The draft is text to copy.
- Sample quotes are synthetic and marked as such.

## Submission status (updated 2026-12-31)

- **Web app deployed over public HTTPS:** https://merry-shipmas-procuremate.vercel.app (Vercel, Next.js; `/api/compare` verified live, 15/15 smoke checks on 2026-12-31).
- **GitHub public repo:** https://github.com/antjs2109-make/procuremate-agent (MIT `LICENSE` added 2026-12-31).
- **Agentverse:** hosted agent *ProcureMate Quote Review* (`@procuremate-quote-re`) is live on Agentverse and ASI:One available; it calls this deployment's `/api/compare` for the `sample` flow.
- **v2 shipped from peer feedback** (see top of this file): messy sample + input/confidence note.
- **2026-12-31 maintenance:** added the optional Future AGI adapter (off by default), documentation set [`docs/`](docs/), reproducible PII/secret audit (`scripts/pii_audit.py`, 0 findings), and the LICENSE file on GitHub. No application behaviour changed; the live deployment was re-verified after the documentation update.
- **Remaining at submission:** 60-second demo recording and the event's 2/2/1 peer-feedback gate (done via the Merry Shipmas app).
