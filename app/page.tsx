import Link from "next/link";

export default function HomePage() {
  return (
    <>
      <section className="hero">
        <div className="container hero-grid">
          <div>
            <p className="eyebrow">ProcureMate Agent · Fetch.ai main challenge</p>
            <h1>
              Don&rsquo;t miss the change <em>hidden in the quote.</em>
            </h1>
            <p className="hero__lead">
              Compare a previous and a current supplier quote, catch what moved in prices and commercial terms, and
              prepare an evidence-backed review before you approve a purchase.
            </p>
            <div className="hero__actions">
              <Link href="/review" className="btn btn--primary">
                Compare two quotes
              </Link>
              <Link href="/review?sample=1" className="btn">
                Try sample data
              </Link>
            </div>
            <p className="hero__meta">Built for procurement, purchasing and operations teams.</p>
            <div className="hero__proof">
              <div className="proof">
                <b>Code</b>
                <span>does every calculation</span>
              </div>
              <div className="proof">
                <b>Evidence</b>
                <span>previous and current value on every flag</span>
              </div>
              <div className="proof">
                <b>You</b>
                <span>keep the purchase decision</span>
              </div>
            </div>
          </div>

          <div className="hero-panel" aria-label="Sample comparison preview">
            <div className="hero-panel__head">
              <span>Meridian Industrial Supply · Q-2026-041</span>
              <span className="chip chip--high">9 high</span>
            </div>
            <div className="hero-panel__body">
              <div className="mini-quote">
                <span>Previous quote total (Q-2026-014)</span>
                <b className="num">USD 19,872.00</b>
              </div>
              <div className="mini-quote">
                <span>Current quote total</span>
                <b className="num">USD 19,590.00</b>
              </div>
              <div className="mini-quote">
                <span>Headline change</span>
                <b className="num" style={{ color: "var(--ok)" }}>
                  −USD 282.00 (−1.4%)
                </b>
              </div>
              <div className="mini-quote">
                <span>Same-scope price effect</span>
                <b className="num" style={{ color: "var(--high)" }}>
                  +USD 900.00 (+4.8%)
                </b>
              </div>
              <p className="mini-note">
                The total looks lower because 12 maintenance kits were removed and cable quantity fell from 48 to 36.
                Priced like for like, the same items cost 4.8% more — and freight, advance payment, penalty and warranty
                all moved the wrong way.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <h2>A revised quote may look familiar while the numbers have changed.</h2>
          <p className="section__lead">
            Supplier quotes arrive as separate spreadsheets, PDFs and revised documents. A purchasing manager has to work
            out what is different before signing — and a summary alone is not enough when a decision depends on exact
            figures.
          </p>
          <div className="grid-3">
            <article className="feature">
              <span className="feature__no">01</span>
              <h3>Did the unit price increase?</h3>
              <p>
                Every line is matched against its previous version, so a change in one row is not lost behind an
                unchanged total.
              </p>
            </article>
            <article className="feature">
              <span className="feature__no">02</span>
              <h3>Did the total move — and why?</h3>
              <p>
                The review separates a price effect from a scope effect. A lower total that only reflects fewer items is
                not a concession.
              </p>
            </article>
            <article className="feature">
              <span className="feature__no">03</span>
              <h3>Were terms quietly changed?</h3>
              <p>
                Freight, advance payment, late-delivery penalty, penalty cap, warranty, price validity and lead time are
                compared side by side.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <h2>How it works</h2>
          <p className="section__lead">
            Four steps, all driven by the values in the two documents. The agent prepares the review; the purchasing
            team makes the call.
          </p>
          <div className="steps">
            <article className="step-card">
              <h3>Add your quotes</h3>
              <p>Open the sample pair, paste structured quote JSON, or upload a quote data file. Both quotes are read as issued.</p>
            </article>
            <article className="step-card">
              <h3>Compare the numbers</h3>
              <p>Unit-price changes, totals, a same-scope baseline, and supported commercial terms are calculated by code.</p>
            </article>
            <article className="step-card">
              <h3>Review the evidence</h3>
              <p>Each flagged item shows the previous value, the current value and the formula behind the number.</p>
            </article>
            <article className="step-card">
              <h3>Draft your next question</h3>
              <p>A supplier clarification draft is generated from the flagged items. You review it before anything is sent.</p>
            </article>
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="trust">
            <div>
              <p className="eyebrow" style={{ color: "#8fb0ff" }}>
                Trust model
              </p>
              <h2>Calculations first. AI explanations second.</h2>
              <p>
                Numbers come from application logic, not from a language model. The agent can phrase the result in
                plain English, but it does not estimate a price change, a total or a penalty on its own.
              </p>
            </div>
            <ul>
              <li>Identical input produces an identical review — a run fingerprint is printed with every result.</li>
              <li>Every flag carries the values it came from, so a reviewer can check the source.</li>
              <li>No purchase order is approved, no supplier is selected and no message is sent by ProcureMate.</li>
              <li>Only the supported structured format is compared; unstated terms are reported as missing, not guessed.</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container two-col">
          <div className="card">
            <div className="card__head">
              <div>
                <div className="card__title">What this build does</div>
                <div className="card__sub">Available today in the web app and through the agent</div>
              </div>
            </div>
            <div className="card__body prose">
              <ul>
                <li>Compares a previous and a current quote with the same currency and structure.</li>
                <li>Calculates per-line unit-price and amount changes, totals, and a like-for-like price effect.</li>
                <li>Compares freight, advance payment, early-payment discount, penalty, penalty cap, warranty, validity and lead time.</li>
                <li>Checks the supplier&rsquo;s own arithmetic and stated total against the line items.</li>
                <li>Produces risk flags, negotiation points, a purchase-order summary and a supplier clarification draft.</li>
              </ul>
            </div>
          </div>
          <div className="card">
            <div className="card__head">
              <div>
                <div className="card__title">What it deliberately does not do</div>
                <div className="card__sub">Stated plainly, so the review can be trusted</div>
              </div>
            </div>
            <div className="card__body prose">
              <ul>
                <li>No automatic purchase approval, supplier selection or email sending.</li>
                <li>No OCR of scanned images and no HWP/XLSX ingestion in this build; structured quote data is required.</li>
                <li>No currency conversion, market-price forecasting or supplier credit scoring.</li>
                <li>No multi-agent negotiation between suppliers.</li>
                <li>No legal conclusion: the review measures differences against your own purchasing thresholds.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="cta-band">
            <div>
              <h2>Know what changed before you sign off.</h2>
              <p>Two synthetic quotes are ready, or bring your own structured quote data.</p>
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <Link href="/review?sample=1" className="btn">
                Start a quote review
              </Link>
              <Link href="/agent" className="btn" style={{ background: "transparent", color: "#fff", borderColor: "rgba(255,255,255,0.5)" }}>
                Meet the agent
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
