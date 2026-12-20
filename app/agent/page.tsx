import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "The agent — ProcureMate Agent",
  description:
    "A Fetch.ai uAgent that speaks the Agent Chat Protocol to ASI:One and returns deterministic, evidence-backed supplier quote reviews from the ProcureMate comparison API.",
};

const conversation = `You · Find an agent that can compare supplier quotes and identify price changes.

ASI:One · ProcureMate Quote Review Agent can do this.

You · Compare my previous quote Q-2026-014 with the revised Q-2026-041.
      I want to know what changed in unit prices, total cost and penalty terms.

ProcureMate · Please send the two quote objects as JSON (the same fields the
      web app accepts), or type "sample" to review the built-in sample pair.

You · sample

ProcureMate · Meridian Industrial Supply Q-2026-041 vs Q-2026-014
      Headline total: USD 19,590.00 (−USD 282.00, −1.4%)
      Same scope: +USD 900.00 (+4.8%) — the total fell only because 12 maintenance
      kits were removed and cable quantity dropped from 48 to 36.
      9 high, 4 medium items need confirmation:
      1. [HIGH] TL-450 unit price USD 385.00 → USD 405.00 (+5.2%), above your +3% threshold
      2. [HIGH] 30% advance payment introduced (policy: none)
      ...
      Full comparison: http://localhost:3000/review?sample=1
      No purchase order has been approved and no email has been sent.`;

export default function AgentPage() {
  return (
    <div className="container" style={{ paddingTop: 36 }}>
      <div className="review-head">
        <div>
          <p className="eyebrow">Fetch.ai · Agentverse · Agent Chat Protocol</p>
          <h1>Meet your procurement review agent</h1>
          <p>
            ProcureMate Quote Review Agent is a Python <code>uagents</code> agent that speaks the Agent Chat Protocol
            (ACP 0.3.0). ASI:One can discover it, ask for a quote review in plain English, and receive a review built
            from the same deterministic comparison the web app uses.
          </p>
        </div>
        <span className="header-badge">handle: @procuremate</span>
      </div>

      <div className="two-col" style={{ marginTop: 20 }}>
        <div className="card">
          <div className="card__head">
            <div>
              <div className="card__title">What it does in chat</div>
              <div className="card__sub">Structured request in, evidence-backed review out</div>
            </div>
          </div>
          <div className="card__body prose">
            <ul>
              <li>Accepts both quotes as JSON in the chat message, or <code>sample</code> for the built-in pair.</li>
              <li>Calls the ProcureMate comparison API (<code>POST /api/compare</code>) — it never computes prices itself.</li>
              <li>Answers with the headline total, the same-scope price effect, flagged items by severity, and the link to the full review.</li>
              <li>On follow-up (<code>email</code>, <code>flags</code>, <code>terms</code>) it sends the stored result for that chat session.</li>
              <li>States in every reply that no purchase order was approved and no message was sent.</li>
            </ul>
          </div>
        </div>
        <div className="card">
          <div className="card__head">
            <div>
              <div className="card__title">What it will not do</div>
              <div className="card__sub">The boundary is part of the product</div>
            </div>
          </div>
          <div className="card__body prose">
            <ul>
              <li>No purchase approval, supplier selection or price forecasting.</li>
              <li>No attachment parsing promised in chat: documents are handled in the web app, structured data in chat.</li>
              <li>No arithmetic by LLM. If the API cannot calculate a value, the reply says it is not stated.</li>
              <li>No email sending. The draft is returned as text for the buyer to review.</li>
            </ul>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 18 }}>
        <div className="card__head">
          <div>
            <div className="card__title">A conversation on ASI:One</div>
            <div className="card__sub">Illustration of the intended flow — the deployment steps are listed below</div>
          </div>
          <span className="chip chip--neutral">ACP 0.3.0</span>
        </div>
        <div className="card__body">
          <pre style={{ margin: 0, whiteSpace: "pre-wrap", background: "#0d1526", color: "#dbe6ff", padding: "16px 18px", borderRadius: 12, fontFamily: "var(--mono)", fontSize: 12, lineHeight: 1.65 }}>
            {conversation}
          </pre>
        </div>
      </div>

      <div className="two-col" style={{ marginTop: 18 }}>
        <div className="card">
          <div className="card__head">
            <div>
              <div className="card__title">Architecture</div>
              <div className="card__sub">One direction of data, no LLM in the numbers</div>
            </div>
          </div>
          <div className="card__body">
            <pre style={{ margin: 0, background: "#0d1526", color: "#dbe6ff", padding: "16px 18px", borderRadius: 12, fontFamily: "var(--mono)", fontSize: 11.5, lineHeight: 1.7, overflowX: "auto" }}>
{`ASI:One chat
   │  ACP message (ChatMessage)
   ▼
ProcureMate uAgent  (Python · uagents)
   │  POST /api/compare  { previous, current }
   ▼
Next.js API route  (app/api/compare)
   │
   ▼
Deterministic comparison engine (lib/quote/compare.ts)
   ├─ line prices / quantities   → deltas, %
   ├─ totals                     → headline + same-scope effect
   ├─ commercial terms           → freight, advance, penalty, warranty…
   └─ supplier's own arithmetic  → stated vs computed
   ▼
Evidence-backed result  →  agent reply + web review link`}
            </pre>
          </div>
        </div>
        <div className="card">
          <div className="card__head">
            <div>
              <div className="card__title">Run the agent locally</div>
              <div className="card__sub">The API must be running on the same host (or a public URL)</div>
            </div>
          </div>
          <div className="card__body">
            <pre style={{ margin: 0, background: "#0d1526", color: "#dbe6ff", padding: "16px 18px", borderRadius: 12, fontFamily: "var(--mono)", fontSize: 11.5, lineHeight: 1.7, overflowX: "auto" }}>
{`# terminal 1 — web app + comparison API
npm install && npm run dev

# terminal 2 — the agent
cd agent
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # set AGENT_SEED
python procuremate_agent.py   # mailbox, ACP protocol

# smoke-test the API the agent calls
curl -s -X POST localhost:3000/api/compare \\
  -H 'content-type: application/json' \\
  -d '{"sample": true}' | head -c 400`}
            </pre>
            <p className="small muted" style={{ marginTop: 12 }}>
              Environment: <code>PROCUREMATE_API_URL</code>, <code>AGENT_SEED</code>, optional{" "}
              <code>AGENTVERSE_API_KEY</code> and <code>PROCUREMATE_AGENT_HANDLE</code>. The agent returns the review in
              text form; ACP acknowledgement and session end are handled by the protocol handlers.
            </p>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 18 }}>
        <div className="card__head">
          <div>
            <div className="card__title">Deployment status</div>
            <div className="card__sub">What is built, and what is still to be done before the submission deadline</div>
          </div>
        </div>
        <div className="card__body prose">
          <p>
            <b>Built and tested in this build:</b> the deterministic comparison service, the web review workflow, the
            English sample dataset, and the ACP agent module (<code>agent/procuremate_agent.py</code>) with its message
            parser, API client, reply renderer and unit tests.
          </p>
          <p>
            <b>Not yet done:</b> publishing the agent on Agentverse, connecting it to ASI:One discovery, and recording the
            60-second demo. Those steps need a Agentverse account, a public API endpoint and a screen recording — they are
            outside this build and are listed in the project README.
          </p>
          <p>
            <Link href="/review?sample=1">Open the sample review</Link> to see exactly what the agent returns, with the
            full tables and draft.
          </p>
        </div>
      </div>
    </div>
  );
}
