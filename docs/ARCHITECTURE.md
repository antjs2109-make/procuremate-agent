# ProcureMate Agent — Architecture

**One line:** a deterministic supplier-quote review engine wrapped in three interfaces — a Next.js web
workbench, a JSON API, and a Fetch.ai uAgent (Agent Chat Protocol 0.3.0) — plus an optional,
off-by-default Future AGI evaluation adapter.

Every number a buyer sees is produced by application code (`lib/quote/compare.ts`). Language models,
where present at all, may only rephrase text that is already complete, and only if they introduce no
new number.

---

## 1. System context

```
                 ┌────────────────────────────────────────────────────────────────┐
  Buyer (browser) ──▶│  Next.js app (Vercel, public HTTPS)                            │
                 │    /              landing                                       │
                 │    /review        input: sample · messy sample · paste · upload │
                 │    /agent         how the Fetch.ai agent is wired              │
                 │    POST/GET /api/compare  ──▶ lib/quote/validate.ts            │
                 │                                   └─▶ lib/quote/compare.ts     │
                 │                                         (all arithmetic)       │
                 └────────────────────────────────────────────────────────────────┘
                                   ▲  POST /api/compare { previous, current, policy?, buyer? }
                                   │
  ASI:One chat ──ACP ChatMessage──▶│  ProcureMate uAgent (Python · uagents 0.27.0)
                                   │    message_parser → service → quote_client → renderer
                                   │    (optional llm_narrative polish with a number guard)

  Future AGI adapter (optional, ENABLE_FUTURE_AGI=false by default)
    future_agi.Guard / ObserveTracer / EvalSuite / SimulateRunner
    runs offline on data/synthetic_quotes_30.json — never on the request path of the live app
```

The hosted agent on Agentverse (`@procuremate-quote-re`) and a locally running agent call the same
public API. If the API is unreachable the agent says so and returns no numbers.

## 2. Components

| Layer | Files | Responsibility | Size |
|---|---|---|---|
| Web UI | `app/page.tsx`, `app/review/page.tsx`, `app/agent/page.tsx`, `components/ReviewWorkbench.tsx`, `components/ComparisonView.tsx` | landing, input (sample / messy sample / paste JSON / upload `.json`), result tables, evidence per flag, copyable draft | ~1.3k LOC TSX |
| API route | `app/api/compare/route.ts` | `POST` compare, `GET` schema, `OPTIONS` CORS; rate limit, body-size cap, error mapping | 159 LOC |
| Validation | `lib/quote/validate.ts` | the single input gate; specific error codes (`MISSING_FIELD`, `INVALID_NUMBER`, `NO_LINES`, `TOO_MANY_LINES` (200), `DUPLICATE_LINE`, `CURRENCY_MISMATCH`) | 244 LOC |
| Comparison engine | `lib/quote/compare.ts` | line matching, totals, same-scope baseline, term diffs, supplier arithmetic, 19 flag codes, negotiation points, PO summary, determinism hash | 892 LOC |
| Draft + formatting | `lib/quote/email.ts`, `lib/quote/format.ts`, `lib/quote/policy.ts`, `lib/quote/samples.ts` | supplier clarification draft, money/percent/date formatting, default buyer thresholds, two synthetic sample pairs (standard + messy) | 526 LOC |
| Reused engine | `lib/engine/*` | calculation primitives (`pctChange`, `stableHash`, `roundWon`), the earlier Korean contract-review rule engine (15 rules), PII masker, Korean email builder — unchanged, 62 tests | ~1.6k LOC |
| Agent | `agent/*.py` | uAgent + ACP handlers, conversation logic, JSON extraction from prose/fences, HTTP client, fixed-template renderer, optional LLM polish with number guard | 912 LOC |
| Future AGI adapter | `future_agi/*.py` | Guard (7 violation codes), Observe tracer, Evaluate suite, Simulate runner over `data/synthetic_quotes_30.json`; SDK import guarded, off by default | 1.6k LOC |
| Tests | `lib/**/__tests__` (vitest), `agent/tests` (pytest), `tests/` (pytest) | 92 + 47 + 49 = **188 tests** | — |
| Ops | `scripts/smoke.mjs`, `scripts/pii_audit.py` | live smoke (15 checks), PII/secret audit | — |

## 3. Request flow — `POST /api/compare`

1. **Rate limit** (in-memory, 30 requests / minute / forwarded IP → `429 RATE_LIMIT`).
2. **Body cap** — `content-length` > 256 KB → `413 PAYLOAD_TOO_LARGE`.
3. **Parse** — invalid JSON → `400 INVALID_JSON`.
4. **Sample shortcut** — `{"sample": true}` → the standard synthetic pair; `{"sample": true, "variant": "messy"}`
   → the messy real-world pair; `todayISO` is injected so date-dependent checks are deterministic per day.
5. **Validate** (`validate.ts`) → typed `CompareInput`, or a specific `422`/`400` error code.
6. **Compare** (`compareQuotes`) → `ComparisonResult`:
   - line diff by SKU/description (unit price, quantity, amount, deltas)
   - `totals`: previous / current / delta / changePct / like-for-like baseline / price effect / scope effect
   - `terms`: field-by-field term change vs the buyer's thresholds
   - supplier arithmetic: stated line amount or total vs computed
   - `flags` (severity + quantified impact + evidence), `negotiationPoints`, `poSummary`, `emailDraft` (labelled unsent), `summary`
   - `meta`: `engineVersion: "1.0.0-merry-shipmas"`, `mathBy: "code"`, `determinismHash`
7. **Respond** `{ ok: true, result }` with `cache-control: no-store`.

The same request always yields the same `determinismHash` (e.g. the standard sample → `89d6177bca01`,
the messy sample → `3a88b9aa999e`); only the injected date can differ across days.

## 4. Calculation model (no hidden guesses)

| Value | Rule |
|---|---|
| Line amount | `round2(quantity × unitPrice)`; the quote's own stated amount is kept separately for the arithmetic check |
| Unit-price change | `(current − previous) ÷ previous` via `pctChange`; division by zero → "not comparable", never a guess |
| Headline total | sum of current line amounts; change = current − previous |
| Same-scope baseline | current quantities priced at previous unit prices (a new line keeps its own current amount so its effect stays attributable) |
| Price effect / scope effect | `current total − baseline` and `baseline − previous total`; they always add up to the headline change |
| Term impact | advance payment × order value, lost early-payment discount × order value, penalty cap × order value — only where derivable without assumptions |
| Missing terms | reported as **not stated** — never substituted |
| Determinism fingerprint | `stableHash` over inputs, calculated values and the flag list |

## 5. Flag catalogue (19 codes)

`UNIT_PRICE_INCREASE`, `LIKE_FOR_LIKE_INCREASE`, `HEADLINE_TOTAL_MISLEADING`, `NEW_LINE_ITEM`,
`LINE_REMOVED`, `QUANTITY_CHANGED`, `LINE_ARITHMETIC_MISMATCH`, `STATED_TOTAL_MISMATCH`,
`ADVANCE_PAYMENT_REQUIRED`, `LATE_PENALTY_WEAKENED`, `PENALTY_CAP_REDUCED`, `WARRANTY_SHORTENED`,
`PRICE_VALIDITY_SHORTENED`, `FREIGHT_NOT_INCLUDED`, `EARLY_PAYMENT_DISCOUNT_REMOVED`,
`LEAD_TIME_EXTENDED`, `INCOTERMS_CHANGED`, `TERMS_NOT_STATED`, `VENDOR_CHANGED`.

Severities are `HIGH / MEDIUM / LOW / INFO` and are driven by the buyer's own thresholds
(`lib/quote/policy.ts`), not by a model.

## 6. Agent layer (Fetch.ai)

- Runtime `uagents==0.27.0`, protocol **Agent Chat Protocol 0.3.0** (`ChatMessage` / `ChatAcknowledgement`
  handlers, `publish_manifest=True`), agent name *ProcureMate Quote Review Agent*, handle `@procuremate`.
- `message_parser.py` pulls JSON out of plain text, fenced blocks or prose and routes intents
  (`sample`, `compare`, follow-ups `email` / `flags` / `terms`).
- `service.py` holds the runtime-independent conversation logic and the last comparison per sender
  (stored in agent storage). `quote_client.py` is the HTTP client. `renderer.py` composes replies from
  fixed templates.
- `llm_narrative.py` is an **optional** polish pass (`PROCUREMATE_LLM_NARRATIVE=1` + `ASI1_API_KEY`):
  the rewritten text is rejected unless its set of numbers is a subset of the original's. Any model
  failure returns the verified text unchanged. Off by default.

## 7. Future AGI adapter (optional)

| Building block | Module | What it does |
|---|---|---|
| **Guard** | `future_agi/guard_wrapper.py` | checks a candidate answer before display: `ARITHMETIC_MISMATCH`, `TAX_DISCOUNT_ERROR`, `UNSUPPORTED_CLAIM`, `CURRENCY_UNIT_MISMATCH` (block), `HIDDEN_FEE`, `MOQ_RISK`, `CONTRACT_RISK` (warn); `apply()` returns a guarded answer (blocked answers carry no headline total) |
| **Observe** | `future_agi/observe_tracer.py` | one trace per call: latency, estimated tokens, guard trigger + violation codes → JSONL |
| **Evaluate** | `future_agi/eval_suite.py` | scores answers against `data/synthetic_quotes_30.json`: factuality, arithmetic accuracy, risk-detection recall, false-positive rate, block accuracy |
| **Simulate** | `future_agi/simulate_runner.py` | runs the 30-case dataset through a naive baseline and the guarded pipeline and compares the scores |

- `ENABLE_FUTURE_AGI` is **false** by default; the SDK import is guarded, nothing in this package makes a
  network call, and the existing `lib/` / `agent/` code is neither imported nor modified by it.
- Latest offline run (30 cases, 6 categories): arithmetic accuracy 0.50 → **1.00**, factuality
  0.937 → **1.00**, unsupported-claim rate 6.3 % → **0 %**, risk-detection recall 0 % → **100 %**,
  false-positive rate 0 % → 0 % (details in [`RESULTS.md`](RESULTS.md)).

## 8. Repository map

```
app/                    Next.js routes (/, /review, /agent, /api/compare)
components/             ReviewWorkbench (input), ComparisonView (result)
lib/quote/              the English quote-comparison layer (new in this build)
lib/engine/             reused deterministic engine + Korean contract-review rules
agent/                  Fetch.ai uAgent (ACP 0.3.0) + tests
future_agi/             optional Future AGI Guard/Observe/Evaluate/Simulate adapter
data/                   synthetic_quotes_30.json (30 labeled cases), demo quotes
tests/                  future_agi adapter tests (49)
scripts/                smoke.mjs (15 live checks), pii_audit.py
docs/                   ARCHITECTURE · SECURITY_REVIEW · PII_AUDIT · RESULTS
evidence/               Merry Shipmas submission receipt + screenshots
```

## 9. Non-goals / boundaries

- No OCR, no PDF/XLSX ingestion in the quote path (structured JSON only; unstated fields are "not stated").
- One currency per comparison (mismatch is refused, never converted).
- No purchase approval, no supplier selection, no message sending — the draft is text to copy.
- No user accounts, no database, no server-side persistence of request bodies.
