# ProcureMate Agent — Security Review

**Reviewed:** 2026-12-31 KST · **Scope:** the public web app, `/api/compare`, the Fetch.ai uAgent code
(`agent/`), the optional Future AGI adapter (`future_agi/`) and the repository contents.
**Method:** source review of every route, validator and outbound call; live checks against
https://merry-shipmas-procuremate.vercel.app (read-only, including the 15-check smoke suite); search for
dangerous sinks (`dangerouslySetInnerHTML`, `eval`, `new Function`, `child_process`, `exec`) → none in
the request path; dependency inventory; PII/secret audit ([`PII_AUDIT.md`](PII_AUDIT.md)).

## 1. What this system is (and is not)

- A **stateless** review tool: it accepts two quote documents, computes a comparison and returns JSON.
  It has **no accounts, no login, no database, no file storage, no cookies, no analytics**.
- It **never approves a purchase, never selects a supplier and never sends a message.** The supplier
  draft is text for the buyer to copy.
- Numbers come from deterministic TypeScript code. Language models are optional and off by default
  (§4).

## 2. Attack surface

| Entry point | Exposure | Notes |
|---|---|---|
| `GET /`, `/review`, `/agent` | public, read-only | static/SSR pages, no secrets in the client bundle |
| `POST /api/compare` | public, unauthenticated, CORS `*` | the only state-changing verb, and it changes no state — pure computation |
| `GET /api/compare` | public | returns the accepted schema and error codes |
| Fetch.ai uAgent (`agent/`) | runs on Agentverse / locally | calls the public API over HTTPS; holds `AGENT_SEED` (agent identity) and, only when the polish pass is enabled, `ASI1_API_KEY` in environment variables — never in the repository |
| `future_agi/` | library only | not imported by the Next.js app; off unless `ENABLE_FUTURE_AGI=true` |

## 3. Controls in place

| Control | Where | Evidence |
|---|---|---|
| Single validation gate with specific error codes (`EMPTY_INPUT`, `INVALID_JSON` → 400; `MISSING_FIELD`, `INVALID_NUMBER`, `NO_LINES`, `TOO_MANY_LINES` (200 lines), `DUPLICATE_LINE`, `CURRENCY_MISMATCH` → 422) — malformed input is refused, never guessed | `lib/quote/validate.ts`, `app/api/compare/route.ts` | `validate.test.ts` (11), smoke: `NO_LINES / 422`, `INVALID_JSON / 400`, `CURRENCY_MISMATCH` refused |
| Request body cap 256 KB → `413 PAYLOAD_TOO_LARGE` | `route.ts` | source |
| Rate limit 30 req/min per forwarded IP → `429 RATE_LIMIT` (in-memory, demo-grade — see §5) | `route.ts` | source |
| No code execution of input: JSON is parsed as data, no `eval`/`Function`/template rendering of user text, no shell | whole `lib/quote`, `app`, `components` | grep for sinks → only `RegExp.exec` hits |
| Output is JSON + React-escaped text (no `dangerouslySetInnerHTML`) | `components/ComparisonView.tsx`, route | grep → none |
| `cache-control: no-store` on API responses; no request bodies logged or stored | `route.ts` | source; API logs only unexpected errors without payload |
| Errors are generic (`INTERNAL` 500) and do not echo stack traces or input | `route.ts` | source |
| LLM number guard: a model rewrite is accepted only if every number in it already exists in the verified reply; any failure → original text; feature off unless `PROCUREMATE_LLM_NARRATIVE=1` **and** `ASI1_API_KEY` set server-side | `agent/llm_narrative.py` | `test_llm_narrative.py` (9) |
| Agent returns **no numbers** when the API is unreachable; invalid JSON returns the exact problem, not a review | `agent/quote_client.py`, `agent/service.py` | `test_quote_client.py` (6), `test_service.py` (9) |
| Future AGI adapter: SDK import guarded, no network calls, `ENABLE_FUTURE_AGI=false` default, refuses live SDK calls with `FutureAgiDisabledError` while disabled | `future_agi/__init__.py`, `config.py` | `tests/test_future_agi_adapter.py` (49) |
| No secrets in the repository: audit for key/token/password shapes → 0 findings; only `.env.example` with placeholder names | `scripts/pii_audit.py` | [`PII_AUDIT.md`](PII_AUDIT.md) |
| Transport: HTTPS only (Vercel), HSTS `max-age=63072000; includeSubDomains; preload` observed on responses | live header check | `curl -sI` 2026-12-31 |
| Determinism: same input → same fingerprint (`stableHash`), so a review cannot silently change between runs | `lib/engine/calc.ts` | smoke: `89d6177bca01` twice; `compare.test.ts` |
| MIT license on the repository | `LICENSE` | — |

## 4. Data flow and privacy

- A request carries only the quote JSON the caller chooses to send (plus optional buyer profile used
  for the draft signature). Nothing is written to disk or a database; the response is computed in memory
  and returned. No cookies, no tracking.
- Sample quotes (`lib/quote/samples.ts`) are **synthetic**: vendor names (Meridian Industrial Supply,
  Cobalt Manufacturing, …), buyer names and e-mail addresses use reserved `.example` domains.
- The only "LLM" path (`agent/llm_narrative.py`) is off by default; when enabled it sends the already
  computed reply text (not raw documents) to the configured OpenAI-compatible endpoint.
- Logs: only unexpected server errors (`console.error("[compare] unexpected", error)`), no payloads.

## 5. Findings and residual risks (honest)

| # | Item | Severity | Assessment / disposition |
|---|---|---|---|
| F1 | **No authentication on `/api/compare`**; CORS allows any origin | Info | By design: it is a public demo that computes on data the caller supplies and stores nothing. An abuser learns only what they sent. |
| F2 | **Rate limit is in-memory** (per instance, resets on cold start, key from `x-forwarded-for`) | Low | Adequate as demo protection, as the code comment states — not a production gateway. No paid downstream API sits in the request path (the optional LLM polish is on the agent side only), so abuse costs only compute. |
| F3 | **Body cap relies on the `content-length` header** | Low | Platform (Vercel) also caps request size. A chunked request without the header would skip the early check; the validator still bounds lines (≤ 200) and numeric fields. |
| F4 | **No CSP / security headers set by the app** beyond the platform defaults (HSTS observed) | Low | Static UI, no third-party scripts, no user-generated HTML. |
| F5 | Supplier draft is plain text meant to be copied; the buyer must review before sending | Info | Stated in the UI and in every reply ("no purchase order and no message sent"). |
| F6 | `agent/` stores the last comparison per sender in agent storage (Agentverse mailbox) | Info | Contains only the quote JSON the sender provided; used for follow-ups (`email`, `flags`, `terms`). |
| F7 | `evidence/SUBMISSION_RECEIPT.md` contains the builder's public hackathon handle | Info | Own public identifier from the event platform, intentional; no third-party data. |
| F8 | `npm audit` not run in this offline environment | Info | Dependency list is small (Next 16.5.1, React 19.3.1, TypeScript 7.0.2, vitest 5.1.2; Python: uagents 0.27.0, python-dotenv 1.2.4). |

No High or Medium findings.

## 6. Mapping to common risk categories

| Category | Status |
|---|---|
| Injection (SQL/command/template) | N/A — no database, no shell, no eval of input; JSON parsed and validated |
| XSS | React-escaped output, no raw HTML injection sinks |
| Broken access control | No protected resources or accounts exist |
| Sensitive data exposure | No PII stored; audit 0 findings; secrets only in environment variables |
| Security misconfiguration | Minimal surface (4 routes); generic error handling; `no-store` API cache |
| Vulnerable components | Small pinned dependency set; `npm audit` pending (F8) |
| Logging/monitoring | Unexpected server errors are logged without payloads |
| SSRF | Server makes no outbound request while serving `/api/compare` or pages |
| Supply chain | Public MIT repo, single maintainer, no postinstall scripts added in app code |

## 7. How to re-verify

```bash
curl -sI https://merry-shipmas-procuremate.vercel.app/               # 200, HSTS
BASE_URL=https://merry-shipmas-procuremate.vercel.app node scripts/smoke.mjs   # 15/15
python3 scripts/pii_audit.py --out docs/pii_audit.json               # 0 findings
grep -rn "dangerouslySetInnerHTML\|eval(\|new Function\|child_process" app components lib agent future_agi  # none in the request path
```

Report a problem by opening an issue on
https://github.com/antjs2109-make/procuremate-agent (no security e-mail is published for this demo).
