# Merry Shipmas 2026 — Submission Form Text

- **Event**: Merry Shipmas 2026 · Fetch.ai main challenge — *Get Your Agent Hired*
- **Deadline**: 2026-12-20 16:59 KST
- **Project**: ProcureMate Agent — Supplier Quote Review
- **Copy source**: Gemini NEON final submission text (`Re: Q-1218-01`, 2026-12-18)
- **Repo**: `work/merry-shipmas-procuremate/` (README, app, agent)

---

## Project description — final submission copy (English)

### Problem
B2B procurement teams manually reconcile inconsistent vendor quotes across PDFs and spreadsheets, leading to slow cycles, overlooked hidden fees, and costly arithmetic or SLA risks.

### Solution
ProcureMate Agent is an autonomous B2B quote-comparison and risk-detection agent built with Fetch.ai uAgents (ACP 0.3.0). It ingests multi-vendor quotes, normalizes line items, detects pricing anomalies and hidden risks, and generates an audit-ready comparison matrix.

### Tech Stack
Fetch.ai uAgents (ACP 0.3.0), Agentverse registration, REST API backend, English web UI deployed over public HTTPS, verified with 92/92 core and 47/47 agent test suites.

### Differentiation
Unlike generic LLM summarizers, ProcureMate pairs deterministic line-item arithmetic verification with agent-to-agent ACP messaging, ensuring repeatable, auditable procurement decisions.

---

## Short-form fields (for Luma / submission text boxes)

- **Project name**: ProcureMate Agent — Supplier Quote Review
- **Tagline**: Autonomous, verifiable B2B procurement on Fetch.ai.
- **One-liner**: A Fetch.ai uAgent that compares supplier quotes, flags hidden fees and arithmetic risks, and returns an audit-ready decision matrix.
- **Built with**: Fetch.ai uAgents (ACP 0.3.0), Agentverse, REST API backend, English web UI (Next.js), deterministic TypeScript comparison engine, Python agent test suite.

### 3-Line Executive Summary (Gemini `Re: Q-1219-07`, 2026-12-19)
*(제출 직전 실제 라이브 입력 형식·출력 항목과 1:1 대조 후 사용)*
- **Problem**: Manufacturing and operations teams still lose hours manually cross-checking fragmented vendor quotes, hidden lead-time risks, and compliance gaps across spreadsheets and emails before every purchase order.
- **Solution**: ProcureMate AI is an autonomous procurement agent on Agentverse that ingests multi-vendor RFQs, normalizes line-item pricing, flags supplier and delivery risks in real time, and outputs an audit-ready comparison matrix in seconds.
- **Impact**: By turning reactive quote chasing into structured, verifiable decision briefs, ProcureMate AI cuts sourcing triage time from hours to minutes while helping lean ops teams prevent costly supply disruptions before signing.

---

## Verified test numbers (match `README.md`, observed 2026-12-17)

| Suite | Result |
| --- | --- |
| TypeScript unit tests (`npm test`) — core engine (reused) + quote layer (new) | **92/92 passed** (62 + 30) |
| Python agent tests (`pytest -q` in `agent/`) | **47/47 passed** |
| Total automated tests | **139** (92 + 47) |
| API/page smoke checks (`npm run smoke`) | **15/15 passed** |
| Production build (`npm run build`) | Passed — `/`, `/review`, `/agent`, `/api/compare` |

The submission copy above cites "92/92 core and 47/47 agent test suites" — these match the README. The 15/15 smoke checks are additional and are not part of the 139 total. The 60-second video script is in `DEMO_SCRIPT_60S.md`.

Sample output (synthetic quotes, safe to show): total **USD 19,590.00** vs previous **USD 19,872.00** (−1.4%); same-scope price effect **+USD 900.00 (+4.8%)**; **9 high / 4 medium / 2 low / 1 info** flags; supplier arithmetic catch **USD 1,630 stated vs 36 × 42.50 = USD 1,530**; determinism hash `89d6177bca01`.

---

## Pre-submission checks (must confirm before submitting)

The form copy is the Gemini final and is ready to paste. Three statements in it depend on work that was still open when this file was written:

1. **"Agentverse registration"** — README's *Not built yet* lists Agentverse registration/profile publication as pending. Confirm the agent is registered (handle prepared: `@procuremate`, name *ProcureMate Quote Review Agent*) and replace the placeholder with the real agent address.
2. **"English web UI deployed over public HTTPS"** — no public HTTPS URL was recorded in the repo/README as of this writing; README lists deployment as a next step. Deploy the app and confirm the live URL before submitting, or this clause will not be true.
3. **Agent ↔ live API** — set `PROCUREMATE_API_URL` to the deployed HTTPS app and run `python preview.py "sample" --follow-up email` from the agent environment; also confirm discovery from ASI:One.

Other known limits (from README) to respect in the submission text and demo:

- Input is structured quote data (JSON); the build has no OCR and no XLSX/PDF ingestion. "Across PDFs and spreadsheets" describes the buyer's problem, not an ingestion feature — do not claim automatic PDF/Excel parsing.
- One currency per comparison; no purchase is approved and no supplier is chosen — the output is a reviewed decision matrix and a draft clarification email.
- Sample quotes are synthetic and labelled as such.
- 60-second demo recording and peer feedback (2 requested / 2 received / 1 reflected) are also listed in README as remaining submission tasks.
