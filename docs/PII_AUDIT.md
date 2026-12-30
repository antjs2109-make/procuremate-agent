# ProcureMate Agent — PII & Secret Audit (0 findings)

**Audited:** 2026-12-31 KST · **Scope:** every file tracked by git in
`github.com/antjs2109-make/procuremate-agent` (81 files at audit time: app, engine, agent, future_agi
adapter, tests, data, docs incl. this audit, evidence; `node_modules`, `.venv`, `.next` are not tracked).
**Tool:** [`scripts/pii_audit.py`](../scripts/pii_audit.py) (stdlib only, read-only) →
machine-readable result [`docs/pii_audit.json`](pii_audit.json).

## 1. Result

```
pii_audit: tracked 81 · scanned 81 · findings 0 · synthetic fixtures 31 · forbidden terms checked 0
```

| Category | Real hits | Notes |
|---|---:|---|
| E-mail addresses | **0** | 14 matches, all synthetic fixtures on RFC 2606 reserved `.example` domains |
| Korean mobile numbers | **0** | 12 matches of the single documented fixture `010-1234-5678` |
| Resident-number shapes | **0** | 5 matches of the documented fixture `900101-1234567` |
| Card-number shapes | 0 | — |
| Credentials (private keys, cloud/API tokens, password literals) | **0** | — |
| Tracked `.env` files | 0 | only `agent/.env.example` with placeholder variable names |
| Real company / employer / employee identifiers | **0** | an extra forbidden-term run (`PROCUREMATE_AUDIT_FORBIDDEN`) was clean apart from the public handle in §3 |

## 2. Synthetic fixtures (expected, not personal data)

These values exist only to test the PII-masking helpers, the sample quotes, and to document this audit;
none belongs to a person. (The counts above include the copies quoted in this document and in
`docs/pii_audit.json`.)

| Value | Kind | Where |
|---|---|---|
| `a.b@corp.example` | e-mail | `lib/engine/__tests__/mask.test.ts` |
| `mkim@hanbit-office.example` | e-mail | `data/demo/contract_2026.json`, `mask.test.ts` |
| `npurchasing@cobalt-mfg.example`, `purchasing@cobalt-mfg.example` | e-mail | `agent/tests/fixtures/sample_result.json`, `lib/quote/samples.ts` |
| `purchasing@techwin.example` | e-mail | `lib/engine/preset.ts`, `email.test.ts` |
| `010-1234-5678` | phone | `data/demo/contract_2026.json`, `mask.ts`, `mask.test.ts` |
| `900101-1234567` | resident-number shape | `lib/engine/mask.test.ts` |

Names used in samples (vendors *Meridian Industrial Supply*, buyer *Cobalt Manufacturing*, sender
*Jordan Ellis*, …) are invented for the synthetic quotes.

## 3. Real identifiers that are public by design

| Identifier | Why it is in the repository |
|---|---|
| `github.com/antjs2109-make/procuremate-agent` and the GitHub account name | the public repository itself |
| `@mungyu6` (Builder #2757) in `evidence/SUBMISSION_RECEIPT.md` | the builder's own public handle on the Merry Shipmas event platform |
| `https://merry-shipmas-procuremate.vercel.app`, Agentverse agent address `agent1qgva…jm49l` | the live deployment and its public hosted agent |
| `@procuremate`, `@procuremate-quote-re` | public agent handle / Agentverse handle |

With the optional stricter run
`PROCUREMATE_AUDIT_FORBIDDEN="mungyu,문규,unansrb,…"` the single hit is `@mungyu6` in
`evidence/SUBMISSION_RECEIPT.md` — the owner's own public hackathon handle, not third-party data. No
personal e-mail address, phone number, address, birthday, workplace or employee identifier of the owner
appears anywhere in the repository.

## 4. Secrets

- No private key blocks, cloud access keys, GitHub/OpenAI/Slack/Google token shapes, or literal
  passwords/API keys in any tracked file.
- `agent/.env.example` lists variable **names** only (`AGENT_SEED`, `PROCUREMATE_API_URL`, …) with
  placeholder values; real values live in the deployment environment.
- The `ASI1_API_KEY` used by the optional polish pass is read from the environment at runtime and never
  shipped to the browser or committed.

## 5. Reproduce

```bash
python3 scripts/pii_audit.py --out docs/pii_audit.json
# optional, with terms kept out of the public repository:
PROCUREMATE_AUDIT_FORBIDDEN="term1,term2" python3 scripts/pii_audit.py
```

Exit code 0 = clean. The JSON report lists the synthetic matches so a reviewer can see exactly what was
classified and why.
