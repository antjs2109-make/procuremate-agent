"use client";

import { Fragment, useState } from "react";

import { formatDate, formatMoney, formatPct, formatQty, formatSignedMoney } from "@/lib/quote/format";
import type { ComparisonResult, LineDiff, RiskFlag, Severity } from "@/lib/quote/types";

const sevChip = (severity: Severity) => {
  const cls = severity === "HIGH" ? "high" : severity === "MEDIUM" ? "medium" : severity === "LOW" ? "low" : "info";
  return <span className={`chip chip--${cls}`}>{severity}</span>;
};

const statusLabel: Record<LineDiff["status"], string> = {
  unchanged: "Unchanged",
  increased: "Unit price up",
  decreased: "Unit price down",
  new: "New line",
  removed: "Removed",
  quantity_changed: "Quantity changed",
};

function LineTable({ result }: { result: ComparisonResult }) {
  const currency = result.current.currency;
  return (
    <div className="card">
      <div className="card__head">
        <div>
          <div className="card__title">Line-by-line comparison</div>
          <div className="card__sub">
            {result.previous.quoteId} ({formatDate(result.previous.issuedAt)}) → {result.current.quoteId} (
            {formatDate(result.current.issuedAt)}) · amounts calculated from quantity × unit price
          </div>
        </div>
        <span className="tag">{result.lines.length} lines</span>
      </div>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th>Line item</th>
              <th>Status</th>
              <th className="num">Qty prev</th>
              <th className="num">Qty now</th>
              <th className="num">Unit prev</th>
              <th className="num">Unit now</th>
              <th className="num">Unit change</th>
              <th className="num">Amount now</th>
              <th className="num">Amount Δ</th>
            </tr>
          </thead>
          <tbody>
            {result.lines.map((line) => (
              <tr
                key={line.key}
                data-tone={
                  line.status === "increased" ? "up" : line.status === "decreased" ? "down" : undefined
                }
              >
                <td>
                  <div className="line-desc">{line.description}</div>
                  <div className="line-key">
                    {line.key} · per {line.unit}
                  </div>
                  <div className="line-formula">{line.formula}</div>
                </td>
                <td>
                  <span
                    className={`chip ${
                      line.status === "increased"
                        ? "chip--high"
                        : line.status === "new"
                          ? "chip--medium"
                          : line.status === "removed"
                            ? "chip--neutral"
                            : "chip--neutral"
                    }`}
                  >
                    {statusLabel[line.status]}
                  </span>
                  {line.arithmetic && (
                    <div className="line-key" style={{ color: "var(--high)" }}>
                      stated {formatMoney(line.arithmetic.stated, currency)}
                    </div>
                  )}
                </td>
                <td className="num">{formatQty(line.previousQty)}</td>
                <td className="num">{formatQty(line.currentQty)}</td>
                <td className="num">
                  {line.previousUnitPrice === null ? "—" : formatMoney(line.previousUnitPrice, currency)}
                </td>
                <td className="num">
                  {line.currentUnitPrice === null ? "—" : formatMoney(line.currentUnitPrice, currency)}
                </td>
                <td className="num delta">
                  {line.unitPriceChangePct === null
                    ? line.status === "new"
                      ? "new"
                      : "—"
                    : `${formatPct(line.unitPriceChangePct)}`}
                </td>
                <td className="num">
                  {line.currentAmount === null ? "—" : formatMoney(line.currentAmount, currency)}
                </td>
                <td className="num delta">
                  {line.amountDelta === null ? "—" : formatSignedMoney(line.amountDelta, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TermsTable({ result }: { result: ComparisonResult }) {
  const changed = result.terms.filter((t) => t.change !== "same");
  return (
    <div className="card">
      <div className="card__head">
        <div>
          <div className="card__title">Commercial terms</div>
          <div className="card__sub">Compared field by field against the previous quote and your review thresholds</div>
        </div>
        <span className="tag">{changed.length} changed</span>
      </div>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th>Term</th>
              <th>Previous quote</th>
              <th>Current quote</th>
              <th>Change</th>
              <th>Review threshold</th>
            </tr>
          </thead>
          <tbody>
            {result.terms.map((term) => (
              <tr key={term.field}>
                <td className="line-desc">{term.label}</td>
                <td>{term.previous}</td>
                <td style={{ fontWeight: 600 }}>{term.current}</td>
                <td>
                  {term.change === "same" ? (
                    <span className="chip chip--neutral">No change</span>
                  ) : term.change === "worse" ? (
                    <span className="chip chip--high">Weaker</span>
                  ) : (
                    <span className="chip chip--ok">Improved</span>
                  )}
                </td>
                <td className="small muted">{term.policyLine ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FlagItem({ flag, currency }: { flag: RiskFlag; currency: string }) {
  return (
    <details className="flag" id={flag.id}>
      <summary className="flag__head">
        {sevChip(flag.severity)}
        <div style={{ flex: 1 }}>
          <div className="flag__title">{flag.title}</div>
          <div className="flag__meta">
            {flag.category} · {flag.evidence.ref}
            {flag.quantifiedImpact !== null && (
              <> · quantified: {formatSignedMoney(flag.quantifiedImpact, currency)}</>
            )}
          </div>
        </div>
        <span className="tag">detail</span>
      </summary>
      <div className="flag__body">
        <p className="flag__detail">{flag.detail}</p>
        <div className="evidence">
          <div className="evidence__row">
            <span>Source</span>
            <b>{flag.evidence.ref}</b>
          </div>
          <div className="evidence__row">
            <span>Previous</span>
            <b>{flag.evidence.previousValue ?? "not present"}</b>
          </div>
          <div className="evidence__row">
            <span>Current</span>
            <b>{flag.evidence.currentValue ?? "not present"}</b>
          </div>
          {flag.evidence.formula && (
            <div className="evidence__row">
              <span>Calculation</span>
              <b>{flag.evidence.formula}</b>
            </div>
          )}
        </div>
        {flag.negotiation && (
          <div className="ask">
            <b>Negotiation point</b>
            {flag.negotiation.ask}
          </div>
        )}
      </div>
    </details>
  );
}

export function ComparisonView({ result }: { result: ComparisonResult }) {
  const [copied, setCopied] = useState(false);
  const currency = result.current.currency;
  const { totals, poSummary } = result;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${result.emailDraft.subject}\n\n${result.emailDraft.body}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const bannerClass =
    poSummary.recommendedAction === "hold"
      ? "banner banner--hold"
      : poSummary.recommendedAction === "proceed_with_notes"
        ? "banner banner--notes"
        : "banner banner--ok";
  const bannerTitle =
    poSummary.recommendedAction === "hold"
      ? "Hold the purchase order until these items are confirmed"
      : poSummary.recommendedAction === "proceed_with_notes"
        ? "Proceed with written confirmation"
        : "No item exceeded your review thresholds";

  return (
    <div className="result-stack">
      <div className={bannerClass}>
        <div>
          <strong>{bannerTitle}</strong>
          {poSummary.actionReason}
        </div>
      </div>

      <div className="summary-row">
        <div className="stat stat--accent">
          <div className="stat__label">Current quote total</div>
          <div className="stat__value">{formatMoney(totals.currentSubtotal, currency)}</div>
          <div className="stat__sub">sum of {result.current.lines.length} line items</div>
        </div>
        <div className="stat">
          <div className="stat__label">Headline change</div>
          <div className="stat__value" style={{ color: totals.delta > 0 ? "var(--high)" : "var(--ok)" }}>
            {formatSignedMoney(totals.delta, currency)}
            <small>{formatPct(totals.changePct)}</small>
          </div>
          <div className="stat__sub">vs {formatMoney(totals.previousSubtotal, currency)}</div>
        </div>
        <div className="stat">
          <div className="stat__label">Same-scope price effect</div>
          <div className="stat__value" style={{ color: totals.likeForLikeDelta > 0 ? "var(--high)" : "var(--ok)" }}>
            {formatSignedMoney(totals.likeForLikeDelta, currency)}
            <small>{formatPct(totals.likeForLikeChangePct)}</small>
          </div>
          <div className="stat__sub">scope change {formatSignedMoney(totals.scopeDelta, currency)}</div>
        </div>
        <div className="stat stat--high">
          <div className="stat__label">Flags</div>
          <div className="stat__value">
            {result.summary.high}
            <small>high</small>
          </div>
          <div className="stat__sub">
            {result.summary.medium} medium · {result.summary.low} low · {result.summary.info} info
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card__head">
          <div>
            <div className="card__title">Why the total moved</div>
            <div className="card__sub">Headline change split into a scope effect and a price effect</div>
          </div>
        </div>
        <div className="card__body">
          <table className="data-table">
            <tbody>
              <tr>
                <td>Previous quote total ({result.previous.quoteId})</td>
                <td className="num">{formatMoney(totals.previousSubtotal, currency)}</td>
              </tr>
              <tr>
                <td>Scope effect — items removed or quantities reduced</td>
                <td className="num delta" style={{ color: totals.scopeDelta > 0 ? "var(--high)" : "var(--ok)" }}>
                  {formatSignedMoney(totals.scopeDelta, currency)}
                </td>
              </tr>
              <tr>
                <td>
                  Price effect — current quantities at previous unit prices
                  <div className="line-formula">
                    baseline {formatMoney(totals.likeForLikeBaseline, currency)} = current lines at {result.previous.quoteId} prices
                  </div>
                </td>
                <td className="num delta" style={{ color: totals.likeForLikeDelta > 0 ? "var(--high)" : "var(--ok)" }}>
                  {formatSignedMoney(totals.likeForLikeDelta, currency)}
                </td>
              </tr>
              <tr>
                <td style={{ fontWeight: 700 }}>Current quote total</td>
                <td className="num" style={{ fontWeight: 800 }}>
                  {formatMoney(totals.currentSubtotal, currency)}
                </td>
              </tr>
            </tbody>
          </table>
          <p className="small muted" style={{ marginTop: 10 }}>
            {result.summary.headline}
          </p>
        </div>
      </div>

      <LineTable result={result} />

      <div className="card">
        <div className="card__head">
          <div>
            <div className="card__title">Risk flags</div>
            <div className="card__sub">
              Sorted by severity, then by quantified impact. Open an item to see the values behind it.
            </div>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <span className="chip chip--high">{result.summary.high} high</span>
            <span className="chip chip--medium">{result.summary.medium} medium</span>
            <span className="chip chip--low">{result.summary.low + result.summary.info} low/info</span>
          </div>
        </div>
        <div className="flag-list">
          {result.flags.map((flag) => (
            <FlagItem key={flag.id} flag={flag} currency={currency} />
          ))}
          {result.flags.length === 0 && (
            <div className="card__body muted">No item exceeded the review thresholds in this comparison.</div>
          )}
        </div>
      </div>

      <TermsTable result={result} />

      <div className="two-col">
        <div className="card">
          <div className="card__head">
            <div>
              <div className="card__title">Negotiation points</div>
              <div className="card__sub">Ordered by severity and money impact</div>
            </div>
            <span className="tag">{result.negotiationPoints.length}</span>
          </div>
          <div className="card__body">
            <ol className="negotiation-list">
              {result.negotiationPoints.map((point, i) => (
                <li key={i}>
                  <div>
                    <b>{point.ask}</b>
                    <span>{point.rationale}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>

        <div className="card">
          <div className="card__head">
            <div>
              <div className="card__title">Purchase-order summary</div>
              <div className="card__sub">
                {poSummary.vendor} · {poSummary.quoteId} · {formatDate(poSummary.issuedAt)}
              </div>
            </div>
            <span className="tag">{poSummary.recommendedAction.replace(/_/g, " ")}</span>
          </div>
          <div className="card__body">
            <dl className="kv">
              <dt>Line items</dt>
              <dd>{poSummary.lineCount}</dd>
              <dt>Order total</dt>
              <dd>{formatMoney(poSummary.currentSubtotal, currency)}</dd>
              <dt>Price effect (same scope)</dt>
              <dd>{formatSignedMoney(poSummary.priceEffect, currency)}</dd>
              {poSummary.keyTerms.map((term) => (
                <Fragment key={term.label}>
                  <dt>{term.label}</dt>
                  <dd>{term.value}</dd>
                </Fragment>
              ))}
            </dl>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card__head">
          <div>
            <div className="card__title">Supplier clarification draft</div>
            <div className="card__sub">
              Written from the flagged values only · reply-by {formatDate(result.emailDraft.replyBy)} · nothing is sent
              automatically
            </div>
          </div>
          <span className="chip chip--neutral">Draft only</span>
        </div>
        <div className="card__body">
          <div className="draft-subject">{result.emailDraft.subject}</div>
          <div className="draft-body" aria-label="Email draft body">
            {result.emailDraft.body}
          </div>
          <div className="card-actions">
            <button className="btn btn--primary btn--sm" onClick={copy} type="button">
              {copied ? "Copied" : "Copy draft"}
            </button>
            <button className="btn btn--sm" onClick={() => window.print()} type="button">
              Print review
            </button>
            <span className="spacer" />
            <span className="small muted">
              {result.emailDraft.citedFlags.length} flagged items cited · no message was sent
            </span>
          </div>
        </div>
      </div>

      <div className="hash-line">
        <span>engine {result.meta.engineVersion}</span>
        <span>math by {result.meta.mathBy}</span>
        <span>run fingerprint {result.meta.determinismHash}</span>
        <span>same input → same result</span>
      </div>
    </div>
  );
}
