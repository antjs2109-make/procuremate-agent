# ProcureMate Agent — Results & Evidence (measured 2026-12-31 KST)

Everything below was run against the repository in this folder and the live deployment on
2026-12-31. Commands are copy-paste reproducible. Where a number is *not* verified, it says so.

## 1. At a glance

| What | Value | How it was measured |
|---|---|---|
| Live web app | **200 OK** · https://merry-shipmas-procuremate.vercel.app | `curl -sI …/` and `/review?sample=1` |
| Live API | `POST /api/compare {"sample":true}` → 200 · `determinismHash 89d6177bca01`; `{"sample":true,"variant":"messy"}` → `3a88b9aa999e` | live request, 2026-12-31 |
| Live smoke suite | **15/15 checks passed** | `BASE_URL=https://merry-shipmas-procuremate.vercel.app node scripts/smoke.mjs` |
| TypeScript unit tests | **92/92 passed** (7 files; 62 reused engine + 30 new quote layer) | `npx vitest run` |
| Python agent tests | **47/47 passed** (6 files, no network) | `pytest -q agent/tests` |
| Future AGI adapter tests | **49/49 passed** (offline, deterministic) | `pytest -q tests` |
| **Total automated tests** | **188** | 92 + 47 + 49 |
| Production build | passed; routes `/`, `/review`, `/agent`, `/api/compare` | `npm run build` |
| PII / secret audit | **0 findings** (5 synthetic `.example` e-mails + 2 synthetic fixtures only) | `python3 scripts/pii_audit.py` → [`PII_AUDIT.md`](PII_AUDIT.md) |
| License | MIT | `LICENSE` |

## 2. The headline result (standard sample, live)

Synthetic quotes, identical unit prices except where stated; everything calculated in code.

| Metric | Value |
|---|---|
| Previous total | USD 19,872.00 |
| Current total (headline) | USD 19,590.00 — **−USD 282.00 (−1.4 %)** |
| Same-scope (like-for-like) baseline | USD 18,690.00 |
| **Same-scope price effect** | **+USD 900.00 (+4.8 %)** — the "saving" is scope, not price |
| Scope effect | −USD 1,182.00 |
| Flags | **9 HIGH · 4 MEDIUM · 2 LOW · 1 INFO** |
| Supplier arithmetic error caught | stated USD 1,630 vs 36 × 42.50 = USD 1,530 (computed vs stated total diff USD 100) |
| Output | risk flags with evidence, negotiation points, PO summary, unsent supplier clarification draft |
| Determinism | two identical requests → same `determinismHash 89d6177bca01` |

The **messy** variant (`{"sample": true, "variant": "messy"}`) models a quote re-typed from a supplier
e-mail — missing SKUs, a VAT line added, a stated-amount error, and most terms missing — and returns
`determinismHash 3a88b9aa999e`; unstated fields are reported as "not stated", never filled in.

## 3. Future AGI adapter — baseline vs guarded (offline, 30 synthetic cases, 6 categories)

`python -m future_agi.simulate_runner --json` — baseline = naive answer that trusts the supplier's stated
totals; guarded = the same answer passed through `future_agi.Guard`. Dataset `data/synthetic_quotes_30.json`
(30 cases in 6 categories: arithmetic mismatch 6, clean control 6, currency/unit confusion 4, hidden-fee
omission 4, tax/discount error 5, unsupported-claim hallucination 5). Deterministic; no network;
`ENABLE_FUTURE_AGI` stays `false`.

| Metric | Baseline | Guarded | Δ |
|---|---:|---:|---:|
| Arithmetic accuracy | 0.50 | **1.00** | +0.50 |
| Factuality (faithfulness) | 0.937 | **1.00** | +0.063 |
| Unsupported-claim rate | 6.3 % | **0 %** | −6.3 pp |
| Risk-detection recall | 0.00 | **1.00** | +1.00 |
| Issue-detection rate | 0.00 | **1.00** | +1.00 |
| Block accuracy (currency/unit mismatch) | 0.00 | **1.00** | +1.00 |
| False-positive rate (clean controls) | 0 % | 0 % | 0 |

Observe summary: 60 traced calls (30 baseline + 30 guarded), guard triggered on 24/30 cases (80 %),
average guarded latency 0.05 ms (in-process), total estimated tokens 39,812.

## 4. Test inventory

| Suite | Files | Tests | Notes |
|---|---:|---:|---|
| `lib/engine/__tests__` (vitest) | 5 | 62 | reused deterministic engine — still green |
| `lib/quote/__tests__` (vitest) | 2 | 30 | new English comparison layer + validation |
| `agent/tests` (pytest) | 6 | 47 | parser 11 · renderer 8 · service 9 · llm guard 9 · quote client 6 · module wiring 4 |
| `tests/test_future_agi_adapter.py` (pytest) | 1 | 49 | Guard · Observe · Evaluate · Simulate · config flags |
| **Total** | **14** | **188** | |

Live smoke (`scripts/smoke.mjs`): GET schema · sample 200 · totals 19,872 → 19,590 · same-scope 900 / −1,182 ·
flags 9H 4M 2L 1I · supplier arithmetic flag · draft labelled unsent · determinism hash · NO_LINES 422 ·
currency mismatch refused · INVALID_JSON 400 · pages `/`, `/review`, `/review?sample=1`, `/agent` render.

## 5. What is deliberately *not* claimed

- No OCR / PDF / XLSX ingestion in the quote path (structured JSON only).
- No purchase approval, supplier selection or message sending.
- No user accounts, no database, no persistence of request bodies.
- Future AGI figures come from a **synthetic** 30-case dataset — they show the guard layer works, not
  field accuracy on real supplier documents.
- `npm audit` was not run in this offline environment.

## 6. Reproduce

```bash
# JavaScript
npm install && npx vitest run            # 92 passed
npm run build                            # production build + type check

# Python agent
cd agent && python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
pytest -q                                # 47 passed

# Future AGI adapter (repo root, same venv or any Python 3.12 + pytest)
pytest -q tests                          # 49 passed
python -m future_agi.simulate_runner --json

# Live
BASE_URL=https://merry-shipmas-procuremate.vercel.app node scripts/smoke.mjs   # 15/15
curl -s -X POST https://merry-shipmas-procuremate.vercel.app/api/compare \
  -H 'content-type: application/json' -d '{"sample":true}'

# Audit
python3 scripts/pii_audit.py --out docs/pii_audit.json
```
