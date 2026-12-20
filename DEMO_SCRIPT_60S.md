# ProcureMate Agent — 60-Second Demo Script

- **Submission**: Merry Shipmas 2026 · Fetch.ai main challenge — *Get Your Agent Hired*
- **Deadline**: 2026-12-20 16:59 KST
- **Format**: 16:9 screen recording, English voiceover, 60 seconds
- **Copy source**: Gemini NEON final script (`Re: Q-1218-01` & `Re: Q-1218-07` opening hook, 2026-12-18)
- **Numbers checked against**: `README.md` (build verification 2026-12-17)

---

## Final 60-second script (English)

### Cut 1 · 0:00–0:10 (0:00–0:05 Hook + 0:05–0:10 Problem Setup)
- **Screen**: Messy PDF/Excel vendor quotes (Top fixed caption from 0:00–0:03+: `Hidden Quote Risk → Audited in Seconds (139 Tests)`)
- **Voiceover (0:00–0:05 Hook)**: "One hidden pricing error in a vendor quote can cost a procurement team thousands. Meet ProcureMate—an autonomous Fetch.ai agent backed by 139 passing tests that audits, negotiates, and catches quote risks in seconds."
- **Voiceover (0:05–0:10 Transition)**: "B2B teams lose hours comparing mismatched PDFs and spreadsheets—watch it run live."

### Cut 2 · 0:10–0:25
- **Screen**: ProcureMate web UI, upload 3 vendor quotes
- **Voiceover**: "Meet ProcureMate Agent, powered by Fetch.ai uAgents and ACP 0.3.0. Upload raw vendor quotes in one click."

### Cut 3 · 0:25–0:45
- **Screen**: Split screen — Agentverse/ACP log + risk highlights & normalized comparison table
- **Voiceover**: "Our uAgent normalizes line items, cross-checks unit pricing, and flags hidden surcharges, delivery SLA gaps, and arithmetic mismatches in seconds."

### Cut 4 · 0:45–0:55
- **Screen**: Final recommendation summary + test badge **92/92 & 47/47 passing**
- **Voiceover**: "Backed by 139 passing automated tests, ProcureMate outputs an audit-ready decision matrix with zero manual spreadsheet errors."

### Cut 5 · 0:55–1:00
- **Screen**: Live HTTPS URL & Agentverse address card
- **Voiceover**: "ProcureMate Agent—autonomous, verifiable B2B procurement on Fetch.ai."

---

## Screen-cue sheet

| Cut | Time | Visual | On-screen text / badge | Voiceover |
| --- | --- | --- | --- | --- |
| 1 | 0:00–0:10 | Messy vendor quote files (PDF/Excel) | `Hidden Quote Risk → Audited in Seconds (139 Tests)` | "One hidden pricing error in a vendor quote can cost a procurement team thousands. Meet ProcureMate—an autonomous Fetch.ai agent backed by 139 passing tests that audits, negotiates, and catches quote risks in seconds." |
| 2 | 0:10–0:25 | ProcureMate web UI, upload vendor quotes | ProcureMate Agent · Fetch.ai uAgents · ACP 0.3.0 | "Meet ProcureMate Agent, powered by Fetch.ai uAgents and ACP 0.3.0. Upload raw vendor quotes in one click." |
| 3 | 0:25–0:45 | Split screen: Agentverse/ACP log + risk highlights and normalized comparison table | Normalized line items · Hidden fees · SLA gaps · Arithmetic check | "Our uAgent normalizes line items, cross-checks unit pricing, and flags hidden surcharges, delivery SLA gaps, and arithmetic mismatches in seconds." |
| 4 | 0:45–0:55 | Final recommendation summary | **92/92 & 47/47 passing** (total 139 automated tests) | "Backed by 139 passing automated tests, ProcureMate outputs an audit-ready decision matrix with zero manual spreadsheet errors." |
| 5 | 0:55–1:00 | Live HTTPS URL and Agentverse address card | Live URL: `[record the deployed HTTPS URL]` · Agentverse: `@procuremate` / `[agent address]` | "ProcureMate Agent—autonomous, verifiable B2B procurement on Fetch.ai." |

---

## Verified numbers (must match the real build)

From `README.md` (run and observed 2026-12-17):

| Check | Command | Result |
| --- | --- | --- |
| TypeScript unit tests | `npm test` | **92 passed** (62 reused engine + 30 new quote layer) |
| Python agent tests | `pytest -q` in `agent/` | **47 passed** |
| Total automated tests | 92 + 47 | **139 passed** — matches the Cut 4 voiceover |
| API/page smoke test | `npm run smoke` | **15 checks, all pass** |
| Type check + production build | `npm run build` | Passed (`/`, `/review`, `/agent`, `/api/compare`) |

Test badge to show in Cut 4: **92/92 & 47/47 passing** (the 15/15 smoke checks are a separate suite and are not part of the 139 total).

### Sample numbers that can appear in Cut 3–4

Synthetic sample comparison (safe to show on screen):

- Previous quote total: **USD 19,872.00**
- Current quote total: **USD 19,590.00** (−USD 282.00, −1.4%)
- Same-scope price effect: **+USD 900.00 (+4.8%)**
- Flags: **9 high / 4 medium / 2 low / 1 info**
- Supplier arithmetic catch: line states **USD 1,630**, but 36 × USD 42.50 = **USD 1,530**
- Determinism fingerprint: `89d6177bca01` (same input → same hash)

---

## Fact-check notes before recording

These are places where the supplied voiceover copy is broader than what the current build actually does. Keep the final copy above, but make the footage honest and fix any on-screen mismatch:

1. **PDF/Excel upload**: The current web UI accepts the sample pair, pasted structured quote JSON, or an uploaded **`.json`** file (`accept=".json,application/json"`). README's limits state there is **no OCR and no XLSX/PDF ingestion in this build**. Cut 1's "Messy PDF/Excel vendor quotes" can be b-roll, but Cut 2 should not film a PDF/Excel upload if the app cannot perform it — show the real UI (`/review?sample=1`, paste JSON, or upload a `.json` quote pair), or replace the visual with the structured quote data behind the app.
2. **"3 vendor quotes"**: The tested flow compares **two** quotes (previous vs current). If three files are shown in Cut 2, label them clearly as illustrative b-roll; the actual screen flow is a previous/current pair.

---

## Pre-recording 5-point gate (Gemini `Re: Q-1219-09`, 2026-12-19)

1. **0–5s immediate hook**: Start actual user input + Agentverse live response within 5s (no title slide, code editor, or loading spinner in 0–15s).
2. **Cold-start warmup**: Run 2 warmup calls right before recording/submission and confirm response < 3s.
3. **Agentverse metadata sync**: Verify Agentverse public address, agent name, and README match the live deployed URL 100%.
4. **Zero secrets/errors**: Record in an Incognito window at 1080p (100% zoom) with 0 console errors, 0 API keys/env vars, and 0 broken UI elements.
5. **15s caption readability**: Show 1-line English subtitle within the first 15s (`Hidden Quote Risk → Audited in Seconds (139 Tests)`) + clean one-take audio.
3. **"Hidden surcharges, delivery SLA gaps"**: The build flags terms such as freight not included, advance payment, late penalty weakened/cap reduced, warranty shortened, lead time extended, price validity shortened, Incoterms changed, plus unit-price/like-for-like increases and supplier arithmetic mismatches. Map each on-screen flag to an actual flag from the sample result.
4. **"Live HTTPS URL"**: At the time this file was written, no public deployment URL was recorded in the project (README's *Not built yet* lists deployment and Agentverse registration as next steps). Record Cut 5 only after the app is deployed over public HTTPS and the Agentverse agent is registered; then put the actual URL and agent address on the end card.
5. **"Zero manual spreadsheet errors"**: Keep as the supplied positioning line; it is a marketing claim, not a measured test result. The test counts are the only numeric claims in the voiceover.

---

## Submission-day 3-stage bottleneck timeline (`Re: Q-1220-03`, 2026-12-20 02:40)

- **Stage 1 (before 14:00 KST)**: Public HTTPS deploy (`200 OK` warmup, CORS/SSL check) + Agentverse public profile (`Public`, not `Draft/Private`) verified in Incognito window **before** recording.
- **Stage 2 (before 15:30 KST)**: 60s one-take recording + video upload & playback check completed (fallback if approval arrives after 13:00: 15-min one-take recording + 16:29 KST hard cutoff).
- **Stage 3 (before 16:00 KST)**: Final Luma submission with matching HTTPS/Agentverse/GitHub/Video URLs + confirmation screenshot (60-min buffer; hard cutoff 16:29 KST).
