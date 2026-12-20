/**
 * Deterministic supplier-quote comparison.
 *
 * Every number in the result is computed here from the two quote documents.
 * The only thing this module does not do is write prose beyond fixed templates
 * filled with computed values — and it never estimates a value it cannot derive.
 *
 * Reused from the existing ProcureMate engine (`lib/engine/calc.ts`):
 *   - `pctChange`  — the same percentage-change primitive used by the Korean
 *                    contract-review product since its first prototype.
 *   - `stableHash` — the run fingerprint that proves the same input yields the
 *                    same output.
 */

import { pctChange, stableHash } from "@/lib/engine/calc";
import { buildEmailDraft } from "./email";
import { formatMoney, formatPct, formatQty, formatSignedMoney } from "./format";
import { policyLines, termText } from "./policy";
import type {
  BuyerPolicy,
  BuyerProfile,
  ComparisonResult,
  ComparisonTotals,
  Evidence,
  LineDiff,
  NegotiationNote,
  QuoteDocument,
  QuoteLine,
  RiskFlag,
  Severity,
  TermsDiff,
} from "./types";

export const ENGINE_VERSION = "1.0.0-merry-shipmas";

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const lineAmount = (line: QuoteLine): number => round2(line.quantity * line.unitPrice);
const keyOf = (line: QuoteLine): string =>
  line.sku?.trim() ? line.sku.trim().toUpperCase() : line.description.trim().toLowerCase();
const unitLabel = (line: QuoteLine) => line.unit;

const SEVERITY_ORDER: Record<Severity, number> = { HIGH: 0, MEDIUM: 1, LOW: 2, INFO: 3 };

export interface CompareInput {
  previous: QuoteDocument;
  current: QuoteDocument;
  policy: BuyerPolicy;
  buyer: BuyerProfile;
}

/* ------------------------------------------------------------------ lines */

function buildLines(previous: QuoteDocument, current: QuoteDocument, currency: string): LineDiff[] {
  const prevByKey = new Map(previous.lines.map((l) => [keyOf(l), l]));
  const curByKey = new Map(current.lines.map((l) => [keyOf(l), l]));

  const ordered: { key: string; prev?: QuoteLine; cur?: QuoteLine }[] = [
    ...current.lines.map((l) => ({ key: keyOf(l), cur: l, prev: prevByKey.get(keyOf(l)) })),
    ...previous.lines
      .filter((l) => !curByKey.has(keyOf(l)))
      .map((l) => ({ key: keyOf(l), prev: l })),
  ];

  return ordered.map(({ key, prev, cur }) => {
    const description = cur?.description ?? prev!.description;
    const unit = unitLabel((cur ?? prev)!);
    const prevQty = prev ? prev.quantity : null;
    const curQty = cur ? cur.quantity : null;
    const prevPrice = prev ? prev.unitPrice : null;
    const curPrice = cur ? cur.unitPrice : null;
    const prevAmount = prev ? lineAmount(prev) : null;
    const curAmount = cur ? lineAmount(cur) : null;
    const amountDelta = round2((curAmount ?? 0) - (prevAmount ?? 0));

    const priceChange = prev && cur ? pctChange(prev.unitPrice, cur.unitPrice) : null;
    const qtyChanged = prev && cur ? prev.quantity !== cur.quantity : false;

    let status: LineDiff["status"];
    if (!prev) status = "new";
    else if (!cur) status = "removed";
    else if (priceChange === null || Math.abs(priceChange) < 1e-12) status = qtyChanged ? "quantity_changed" : "unchanged";
    else status = (priceChange ?? 0) > 0 ? "increased" : "decreased";

    const unitPriceDelta = prev && cur ? round2(cur.unitPrice - prev.unitPrice) : null;
    const unitPriceChangePct = priceChange;

    const formula =
      prev && cur
        ? prev.quantity === cur.quantity
          ? `${formatQty(cur.quantity)} ${unit} × ${formatMoney(cur.unitPrice, currency)} = ${formatMoney(curAmount ?? 0, currency)}` +
            (prev.unitPrice !== cur.unitPrice
              ? ` (previous unit price ${formatMoney(prev.unitPrice, currency)})`
              : "")
          : `Quantity ${formatQty(prev.quantity)} → ${formatQty(cur.quantity)} ${unit}; unit price ${formatMoney(prev.unitPrice, currency)} → ${formatMoney(cur.unitPrice, currency)}`
        : prev
          ? `Was ${formatQty(prev.quantity)} ${unit} × ${formatMoney(prev.unitPrice, currency)} = ${formatMoney(prevAmount ?? 0, currency)}`
          : `New line: ${formatQty(cur!.quantity)} ${unit} × ${formatMoney(cur!.unitPrice, currency)} = ${formatMoney(curAmount ?? 0, currency)}`;

    const arithmetic =
      cur && cur.amount !== undefined && cur.amount !== null && Math.abs(cur.amount - (curAmount ?? 0)) >= 0.01
        ? { stated: round2(cur.amount), computed: curAmount ?? 0, diff: round2(cur.amount - (curAmount ?? 0)) }
        : null;

    return {
      key,
      description,
      unit,
      status,
      previousQty: prevQty,
      currentQty: curQty,
      previousUnitPrice: prevPrice,
      currentUnitPrice: curPrice,
      unitPriceDelta,
      unitPriceChangePct,
      previousAmount: prevAmount,
      currentAmount: curAmount,
      amountDelta,
      formula,
      arithmetic,
    };
  });
}

/* ----------------------------------------------------------------- totals */

function buildTotals(previous: QuoteDocument, current: QuoteDocument, lines: LineDiff[]): ComparisonTotals {
  const currency = current.currency;
  const previousSubtotal = round2(previous.lines.reduce((sum, l) => sum + lineAmount(l), 0));
  const currentSubtotal = round2(current.lines.reduce((sum, l) => sum + lineAmount(l), 0));

  const prevByKey = new Map(previous.lines.map((l) => [keyOf(l), l]));
  const likeForLikeBaseline = round2(
    current.lines.reduce((sum, l) => {
      const prev = prevByKey.get(keyOf(l));
      // A line that did not exist before has no previous price, so its current
      // amount is used as its own baseline; the price effect stays attributable.
      return sum + (prev ? round2(l.quantity * prev.unitPrice) : lineAmount(l));
    }, 0),
  );

  const delta = round2(currentSubtotal - previousSubtotal);
  const likeForLikeDelta = round2(currentSubtotal - likeForLikeBaseline);
  const stated = current.statedTotal ?? null;

  return {
    currency,
    previousSubtotal,
    currentSubtotal,
    delta,
    changePct: pctChange(previousSubtotal, currentSubtotal),
    likeForLikeBaseline,
    likeForLikeDelta,
    likeForLikeChangePct: pctChange(likeForLikeBaseline, currentSubtotal),
    scopeDelta: round2(likeForLikeBaseline - previousSubtotal),
    computedVsStated:
      stated === null ? null : { computed: currentSubtotal, stated: round2(stated), diff: round2(stated - currentSubtotal) },
  };
}

/* ------------------------------------------------------------------ terms */

function buildTerms(previous: QuoteDocument, current: QuoteDocument, policy: BuyerPolicy): TermsDiff[] {
  const p = previous.terms;
  const c = current.terms;
  const rows: TermsDiff[] = [];

  const push = (
    field: string,
    label: string,
    prev: string,
    cur: string,
    change: TermsDiff["change"],
    policyLine: string | null,
  ) => rows.push({ field, label, previous: prev, current: cur, change, policyLine });

  const cmp = (a: number | null, b: number | null, betterWhenHigher: boolean): TermsDiff["change"] => {
    if (a === null || b === null) return a === b ? "same" : "worse";
    if (a === b) return "same";
    return betterWhenHigher ? (b > a ? "better" : "worse") : b < a ? "better" : "worse";
  };

  if (p.incoterms || c.incoterms) {
    push(
      "incoterms",
      "Incoterms",
      p.incoterms ?? "not stated",
      c.incoterms ?? "not stated",
      (p.incoterms ?? null) === (c.incoterms ?? null) ? "same" : "worse",
      null,
    );
  }

  push(
    "paymentDays",
    "Payment terms",
    termText.paymentDays(p),
    termText.paymentDays(c),
    cmp(p.paymentDays, c.paymentDays, true),
    null,
  );

  push(
    "advancePaymentPct",
    "Advance payment",
    termText.advance(p),
    termText.advance(c),
    cmp(p.advancePaymentPct ?? 0, c.advancePaymentPct ?? 0, false),
    policyLines.advance(policy),
  );

  push(
    "earlyPaymentDiscountPct",
    "Early-payment discount",
    termText.earlyPay(p),
    termText.earlyPay(c),
    cmp(p.earlyPaymentDiscountPct ?? 0, c.earlyPaymentDiscountPct ?? 0, true),
    null,
  );

  push(
    "lateDeliveryPenaltyPctPerWeek",
    "Late-delivery penalty",
    termText.penalty(p),
    termText.penalty(c),
    cmp(p.lateDeliveryPenaltyPctPerWeek, c.lateDeliveryPenaltyPctPerWeek, true),
    policyLines.penalty(policy),
  );

  push(
    "lateDeliveryPenaltyCapPct",
    "Penalty cap",
    termText.penaltyCap(p),
    termText.penaltyCap(c),
    cmp(p.lateDeliveryPenaltyCapPct, c.lateDeliveryPenaltyCapPct, true),
    policyLines.penaltyCap(policy),
  );

  push(
    "warrantyMonths",
    "Warranty",
    termText.warranty(p),
    termText.warranty(c),
    cmp(p.warrantyMonths, c.warrantyMonths, true),
    policyLines.warranty(policy),
  );

  push(
    "priceValidityDays",
    "Price validity",
    termText.validity(p),
    termText.validity(c),
    cmp(p.priceValidityDays, c.priceValidityDays, true),
    policyLines.validity(policy),
  );

  push(
    "leadTimeDays",
    "Lead time",
    termText.leadTime(p),
    termText.leadTime(c),
    cmp(p.leadTimeDays, c.leadTimeDays, false),
    null,
  );

  push(
    "freightIncluded",
    "Freight",
    termText.freight(p),
    termText.freight(c),
    p.freightIncluded === c.freightIncluded ? "same" : c.freightIncluded === true ? "better" : "worse",
    policyLines.freight(),
  );

  return rows;
}

/* ------------------------------------------------------------------ flags */

interface FlagSeed {
  code: string;
  category: RiskFlag["category"];
  severity: Severity;
  title: string;
  detail: string;
  evidence: Evidence;
  negotiation: RiskFlag["negotiation"];
  quantifiedImpact?: number | null;
}

function buildFlags(input: CompareInput, lines: LineDiff[], totals: ComparisonTotals): RiskFlag[] {
  const { previous, current, policy } = input;
  const currency = current.currency;
  const money = (n: number) => formatMoney(n, currency);
  const seeds: FlagSeed[] = [];

  const prevTotal = totals.previousSubtotal;
  const pctOfPrev = (n: number) => (prevTotal === 0 ? null : (n / prevTotal) * 100);

  /* ---- price ---- */
  for (const line of lines) {
    if (line.status === "increased" && line.unitPriceChangePct !== null) {
      const rate = line.unitPriceChangePct;
      const over = rate * 100 > policy.maxUnitPriceIncreasePct;
      const impact = round2((line.unitPriceDelta ?? 0) * (line.currentQty ?? 0));
      const ref = `Line ${lines.indexOf(line) + 1} · ${line.key}`;
      seeds.push({
        code: "UNIT_PRICE_INCREASE",
        category: "PRICE",
        severity: over ? "HIGH" : "LOW",
        title: `${line.key} unit price ${over ? "above the review threshold" : "increased"} (${formatPct(rate)})`,
        detail:
          `Unit price moved from ${money(line.previousUnitPrice ?? 0)} to ${money(line.currentUnitPrice ?? 0)} per ${line.unit} ` +
          `(${formatSignedMoney(line.unitPriceDelta ?? 0, currency)}, ${formatPct(rate)}).` +
          (over ? ` The buyer threshold for a repeat quote is +${policy.maxUnitPriceIncreasePct}%.` : "") +
          ` At the current quantity (${formatQty(line.currentQty)} ${line.unit}) this is ${formatSignedMoney(impact, currency)}.`,
        evidence: {
          source: "line",
          ref,
          previousValue: `${formatMoney(line.previousUnitPrice ?? 0, currency)} / ${line.unit}`,
          currentValue: `${formatMoney(line.currentUnitPrice ?? 0, currency)} / ${line.unit}`,
          formula: `(${formatMoney(line.currentUnitPrice ?? 0, currency)} − ${formatMoney(line.previousUnitPrice ?? 0, currency)}) ÷ ${formatMoney(line.previousUnitPrice ?? 0, currency)} = ${formatPct(rate)}`,
        },
        negotiation: {
          ask: `Ask ${current.vendor} to hold ${line.key} at ${money(line.previousUnitPrice ?? 0)} per ${line.unit}, or to explain in writing which cost element moved by ${formatPct(rate)}.`,
          rationale: `A repeat order on an unchanged specification normally carries the existing unit price; this line is ${formatSignedMoney(impact, currency)} higher on ${formatQty(line.currentQty)} ${line.unit}.`,
        },
        quantifiedImpact: impact,
      });
    }
    if (line.status === "new") {
      const share = pctOfPrev(line.currentAmount ?? 0);
      const looksLikeFreight = /freight|shipping|handling|delivery surcharge/i.test(line.description);
      if (!(looksLikeFreight && current.terms.freightIncluded === false)) {
        seeds.push({
          code: "NEW_LINE_ITEM",
          category: "SCOPE",
          severity: share !== null && share >= 5 ? "MEDIUM" : "LOW",
          title: `New charge line: ${line.description}`,
          detail: `${money(line.currentAmount ?? 0)} for ${formatQty(line.currentQty)} ${line.unit} did not appear on ${previous.quoteId}` +
            (share === null ? "." : ` (${share.toFixed(1)}% of the previous total).`),
          evidence: {
            source: "line",
            ref: `Line ${lines.indexOf(line) + 1} · ${line.key}`,
            previousValue: null,
            currentValue: money(line.currentAmount ?? 0),
            formula: `${formatQty(line.currentQty)} ${line.unit} × ${money(line.currentUnitPrice ?? 0)}`,
          },
          negotiation: {
            ask: `Ask for this ${money(line.currentAmount ?? 0)} charge to be itemized, and confirm whether it is one-time or recurring.`,
            rationale: "A charge that was not on the previous quote changes the real cost even when the headline total looks lower.",
          },
          quantifiedImpact: line.currentAmount ?? null,
        });
      }
    }
    if (line.status === "removed") {
      seeds.push({
        code: "LINE_REMOVED",
        category: "SCOPE",
        severity: "LOW",
        title: `Line no longer quoted: ${line.description}`,
        detail: `The previous quote included ${formatQty(line.previousQty)} ${line.unit} at ${money(line.previousUnitPrice ?? 0)} ` +
          `(${money(line.previousAmount ?? 0)}). It is absent from ${current.quoteId}, so part of any total decrease is scope, not price.`,
        evidence: {
          source: "line",
          ref: line.key,
          previousValue: `${formatMoney(line.previousAmount ?? 0, currency)}`,
          currentValue: null,
          formula: `${formatQty(line.previousQty)} ${line.unit} × ${money(line.previousUnitPrice ?? 0)}`,
        },
        negotiation: {
          ask: "Confirm in writing that the item is no longer required, and that its cost has not been redistributed into other lines.",
          rationale: "Removing scope is the usual reason a revised total looks cheaper without any price concession.",
        },
        quantifiedImpact: -Math.abs(line.previousAmount ?? 0),
      });
    }
    if (line.status === "quantity_changed") {
      const impact = round2((line.amountDelta ?? 0));
      seeds.push({
        code: "QUANTITY_CHANGED",
        category: "SCOPE",
        severity: "INFO",
        title: `${line.key} quantity changed: ${formatQty(line.previousQty)} → ${formatQty(line.currentQty)} ${line.unit}`,
        detail: `Unit price is unchanged at ${money(line.currentUnitPrice ?? 0)}. The amount moved ${formatSignedMoney(impact, currency)} because the quantity changed.`,
        evidence: {
          source: "line",
          ref: line.key,
          previousValue: `${formatQty(line.previousQty)} ${line.unit}`,
          currentValue: `${formatQty(line.currentQty)} ${line.unit}`,
          formula: `${formatQty(line.currentQty)} × ${money(line.currentUnitPrice ?? 0)} = ${money(line.currentAmount ?? 0)}`,
        },
        negotiation: null,
        quantifiedImpact: impact,
      });
    }
    if (line.arithmetic) {
      seeds.push({
        code: "LINE_ARITHMETIC_MISMATCH",
        category: "DATA",
        severity: "HIGH",
        title: `${line.key}: stated line amount does not match quantity × unit price`,
        detail: `The quote states ${money(line.arithmetic.stated)}, but ${formatQty(line.currentQty)} ${line.unit} × ${money(line.currentUnitPrice ?? 0)} ` +
          `= ${money(line.arithmetic.computed)} (${formatSignedMoney(line.arithmetic.diff, currency)} difference). This review uses the calculated amount.`,
        evidence: {
          source: "line",
          ref: `Line ${lines.indexOf(line) + 1} · ${line.key}`,
          previousValue: null,
          currentValue: money(line.arithmetic.stated),
          formula: `${formatQty(line.currentQty)} × ${money(line.currentUnitPrice ?? 0)} = ${money(line.arithmetic.computed)}`,
        },
        negotiation: {
          ask: `Ask ${current.vendor} to correct the extended amount on ${line.key} to ${money(line.arithmetic.computed)} and reissue the quote.`,
          rationale: "A supplier arithmetic error becomes an overpayment if it is carried into the purchase order.",
        },
        quantifiedImpact: line.arithmetic.diff,
      });
    }
  }

  /* ---- like-for-like vs headline ---- */
  const lflRate = totals.likeForLikeChangePct;
  if (lflRate !== null && lflRate * 100 > policy.maxLikeForLikeIncreasePct) {
    seeds.push({
      code: "LIKE_FOR_LIKE_INCREASE",
      category: "PRICE",
      severity: "HIGH",
      title: `Like-for-like cost up ${(Math.abs(lflRate) * 100).toFixed(1)}%`,
      detail: `Priced at the previous unit prices, the same scope would cost ${money(totals.likeForLikeBaseline)}. ` +
        `The current quote costs ${money(totals.currentSubtotal)} — ${formatSignedMoney(totals.likeForLikeDelta, currency)} more ` +
        `(${formatPct(lflRate)}), above the buyer threshold of ${policy.maxLikeForLikeIncreasePct}%.`,
      evidence: {
        source: "total",
        ref: "Same-scope comparison",
        previousValue: money(totals.likeForLikeBaseline),
        currentValue: money(totals.currentSubtotal),
        formula: `${money(totals.currentSubtotal)} − ${money(totals.likeForLikeBaseline)} = ${formatSignedMoney(totals.likeForLikeDelta, currency)}`,
      },
      negotiation: {
        ask: `Ask for the increase to be capped at ${policy.maxLikeForLikeIncreasePct}% on the unchanged scope, or for a written cost breakdown per line.`,
        rationale: `The same items at current quantities cost ${formatSignedMoney(totals.likeForLikeDelta, currency)} more than at last quote prices.`,
      },
      quantifiedImpact: totals.likeForLikeDelta,
    });
  }

  if (totals.delta < 0 && totals.likeForLikeDelta > 0) {
    seeds.push({
      code: "HEADLINE_TOTAL_MISLEADING",
      category: "PRICE",
      severity: "MEDIUM",
      title: `Headline total ${(totals.changePct ?? 0) < 0 ? "fell" : "rose"} ${(Math.abs(totals.changePct ?? 0) * 100).toFixed(1)}%, but prices rose`,
      detail: `The total moved from ${money(totals.previousSubtotal)} to ${money(totals.currentSubtotal)} ` +
        `(${formatSignedMoney(totals.delta, currency)}). Scope changes account for ${formatSignedMoney(totals.scopeDelta, currency)}; ` +
        `on the same scope, prices add ${formatSignedMoney(totals.likeForLikeDelta, currency)}. The lower total is buying less, not paying less.`,
      evidence: {
        source: "total",
        ref: "Headline vs same-scope",
        previousValue: money(totals.previousSubtotal),
        currentValue: money(totals.currentSubtotal),
        formula: `scope ${formatSignedMoney(totals.scopeDelta, currency)} + price ${formatSignedMoney(totals.likeForLikeDelta, currency)} = ${formatSignedMoney(totals.delta, currency)}`,
      },
      negotiation: {
        ask: "Treat the lower headline total as a scope reduction, not a price concession; keep pressure on the unit-price increase separately.",
        rationale: "A total that falls only because items were removed hides the price movement that will still apply next year.",
      },
      quantifiedImpact: totals.likeForLikeDelta,
    });
  }

  if (totals.computedVsStated && totals.computedVsStated.diff !== null && Math.abs(totals.computedVsStated.diff) >= 0.01) {
    seeds.push({
      code: "STATED_TOTAL_MISMATCH",
      category: "DATA",
      severity: "MEDIUM",
      title: "Stated quote total does not match the line items",
      detail: `The stated total is ${money(totals.computedVsStated.stated ?? 0)}, while the line items add up to ` +
        `${money(totals.computedVsStated.computed)} (${formatSignedMoney(totals.computedVsStated.diff, currency)} difference). ` +
        `This review uses the line-item total.`,
      evidence: {
        source: "quote",
        ref: current.quoteId,
        previousValue: null,
        currentValue: money(totals.computedVsStated.stated ?? 0),
        formula: `sum of lines = ${money(totals.computedVsStated.computed)}`,
      },
      negotiation: {
        ask: "Ask for the quote to be reissued with a total that matches its own line items.",
        rationale: "A mismatch of this kind is corrected either way before a purchase order is issued.",
      },
      quantifiedImpact: totals.computedVsStated.diff,
    });
  }

  /* ---- commercial terms ---- */
  const p = previous.terms;
  const c = current.terms;

  const advance = c.advancePaymentPct ?? 0;
  const prevAdvance = p.advancePaymentPct ?? 0;
  if (advance > policy.maxAdvancePaymentPct || advance > prevAdvance) {
    const over = advance > policy.maxAdvancePaymentPct;
    seeds.push({
      code: "ADVANCE_PAYMENT_REQUIRED",
      category: "TERMS",
      severity: over ? "HIGH" : "MEDIUM",
      title: over ? "Advance payment introduced or increased" : "Advance payment increased",
      detail: `Advance payment moved from ${termText.advance(p)} to ${termText.advance(c)}. ` +
        (over ? `The buyer policy allows ${policy.maxAdvancePaymentPct === 0 ? "no advance payment" : `up to ${policy.maxAdvancePaymentPct}%`}. ` : "") +
        `At this order value that is ${money(round2((advance / 100) * totals.currentSubtotal))} paid before delivery.`,
      evidence: {
        source: "term",
        ref: "Advance payment",
        previousValue: termText.advance(p),
        currentValue: termText.advance(c),
        formula: `${advance}% × ${money(totals.currentSubtotal)} = ${money(round2((advance / 100) * totals.currentSubtotal))}`,
      },
      negotiation: {
        ask: "Ask to remove the advance payment or replace it with payment against shipping documents.",
        rationale: "Prepayment shifts working-capital and delivery risk to the buyer before any goods are inspected.",
      },
      quantifiedImpact: round2((advance / 100) * totals.currentSubtotal),
    });
  }

  const penalty = c.lateDeliveryPenaltyPctPerWeek;
  const prevPenalty = p.lateDeliveryPenaltyPctPerWeek;
  if (penalty === null || (prevPenalty !== null && penalty < prevPenalty)) {
    const belowPolicy = penalty === null || penalty < policy.minLatePenaltyPctPerWeek;
    seeds.push({
      code: "LATE_PENALTY_WEAKENED",
      category: "TERMS",
      severity: belowPolicy ? "HIGH" : "MEDIUM",
      title: penalty === null ? "Late-delivery penalty removed" : `Late-delivery penalty reduced to ${penalty}% per week`,
      detail: `The penalty moved from ${termText.penalty(p)} to ${termText.penalty(c)}. ` +
        (belowPolicy ? `That is below the buyer minimum of ${policy.minLatePenaltyPctPerWeek}% per week.` : ""),
      evidence: {
        source: "term",
        ref: "Late-delivery penalty",
        previousValue: termText.penalty(p),
        currentValue: termText.penalty(c),
        formula: `${termText.penalty(p)} → ${termText.penalty(c)}`,
      },
      negotiation: {
        ask: `Ask to restore the late-delivery penalty to at least ${policy.minLatePenaltyPctPerWeek}% of order value per week, since lead time is also ${termText.leadTime(c)}.`,
        rationale: "With a longer lead time and a weaker penalty, the buyer carries the schedule risk without compensation.",
      },
      quantifiedImpact: null,
    });
  }

  if (c.lateDeliveryPenaltyCapPct !== null && p.lateDeliveryPenaltyCapPct !== null && c.lateDeliveryPenaltyCapPct < p.lateDeliveryPenaltyCapPct) {
    seeds.push({
      code: "PENALTY_CAP_REDUCED",
      category: "TERMS",
      severity: c.lateDeliveryPenaltyCapPct < policy.minLatePenaltyCapPct ? "HIGH" : "MEDIUM",
      title: `Penalty cap reduced to ${c.lateDeliveryPenaltyCapPct}% of order value`,
      detail: `The maximum penalty moved from ${p.lateDeliveryPenaltyCapPct}% to ${c.lateDeliveryPenaltyCapPct}% of order value ` +
        `(${money(round2((p.lateDeliveryPenaltyCapPct / 100) * totals.currentSubtotal))} → ${money(round2((c.lateDeliveryPenaltyCapPct / 100) * totals.currentSubtotal))}).`,
      evidence: {
        source: "term",
        ref: "Penalty cap",
        previousValue: termText.penaltyCap(p),
        currentValue: termText.penaltyCap(c),
        formula: `${c.lateDeliveryPenaltyCapPct}% × ${money(totals.currentSubtotal)} = ${money(round2((c.lateDeliveryPenaltyCapPct / 100) * totals.currentSubtotal))}`,
      },
      negotiation: {
        ask: `Ask to keep the cap at ${p.lateDeliveryPenaltyCapPct}% of order value, or to offset the lower cap with a shorter lead time.`,
        rationale: "The cap is the ceiling of what the supplier will owe if delivery slips.",
      },
      quantifiedImpact: null,
    });
  }

  if (c.warrantyMonths !== null && p.warrantyMonths !== null && c.warrantyMonths < p.warrantyMonths) {
    const belowPolicy = c.warrantyMonths < policy.minWarrantyMonths;
    seeds.push({
      code: "WARRANTY_SHORTENED",
      category: "TERMS",
      severity: belowPolicy ? "HIGH" : "MEDIUM",
      title: `Warranty shortened from ${p.warrantyMonths} to ${c.warrantyMonths} months`,
      detail: `Warranty coverage moved from ${termText.warranty(p)} to ${termText.warranty(c)}.` +
        (belowPolicy ? ` The buyer minimum is ${policy.minWarrantyMonths} months.` : ""),
      evidence: {
        source: "term",
        ref: "Warranty",
        previousValue: termText.warranty(p),
        currentValue: termText.warranty(c),
        formula: `${p.warrantyMonths} months → ${c.warrantyMonths} months`,
      },
      negotiation: {
        ask: `Ask to restore the ${p.warrantyMonths}-month warranty; if the supplier declines, ask for the extended-warranty price as a separate line.`,
        rationale: "A shorter warranty moves repair cost back to the buyer within the same budget cycle.",
      },
      quantifiedImpact: null,
    });
  }

  if (c.priceValidityDays !== null && p.priceValidityDays !== null && c.priceValidityDays < p.priceValidityDays) {
    const belowPolicy = c.priceValidityDays < policy.minPriceValidityDays;
    seeds.push({
      code: "PRICE_VALIDITY_SHORTENED",
      category: "TERMS",
      severity: belowPolicy ? "MEDIUM" : "LOW",
      title: `Price validity shortened to ${c.priceValidityDays} days`,
      detail: `The quote is valid ${termText.validity(c)} (was ${termText.validity(p)}).` +
        (belowPolicy ? ` The buyer minimum is ${policy.minPriceValidityDays} days.` : ""),
      evidence: {
        source: "term",
        ref: "Price validity",
        previousValue: termText.validity(p),
        currentValue: termText.validity(c),
        formula: `${p.priceValidityDays} days → ${c.priceValidityDays} days`,
      },
      negotiation: {
        ask: `Ask for a validity of at least ${policy.minPriceValidityDays} days so the approval and PO cycle can complete at these prices.`,
        rationale: "A short validity window can force a re-quote after internal approval.",
      },
      quantifiedImpact: null,
    });
  }

  if (p.freightIncluded === true && c.freightIncluded === false) {
    const freightLine = current.lines.find((l) => /freight|shipping|handling/i.test(l.description));
    seeds.push({
      code: "FREIGHT_NOT_INCLUDED",
      category: "TERMS",
      severity: "HIGH",
      title: "Freight is no longer included in the price",
      detail: `Freight moved from "${termText.freight(p)}" to "${termText.freight(c)}".` +
        (freightLine
          ? ` A separate line charges ${money(lineAmount(freightLine))} for ${freightLine.description.toLowerCase()}.`
          : " No freight amount is stated, so the delivered cost cannot be confirmed from this quote."),
      evidence: {
        source: "term",
        ref: "Freight",
        previousValue: termText.freight(p),
        currentValue: termText.freight(c),
        formula: freightLine ? `${formatQty(freightLine.quantity)} ${freightLine.unit} × ${money(freightLine.unitPrice)}` : null,
      },
      negotiation: {
        ask: "Ask for freight to be included again (as before), or for a fixed freight cap stated on the quote.",
        rationale: "Unbundled freight is billed at shipment time and cannot be compared with the previous delivered price.",
      },
      quantifiedImpact: freightLine ? lineAmount(freightLine) : null,
    });
  }

  if ((p.earlyPaymentDiscountPct ?? 0) > 0 && (c.earlyPaymentDiscountPct ?? 0) === 0) {
    seeds.push({
      code: "EARLY_PAYMENT_DISCOUNT_REMOVED",
      category: "TERMS",
      severity: "MEDIUM",
      title: "Early-payment discount removed",
      detail: `The previous quote offered ${termText.earlyPay(p)}; the current quote offers none. ` +
        `On ${money(totals.currentSubtotal)} the lost discount is worth ${money(round2(((p.earlyPaymentDiscountPct ?? 0) / 100) * totals.currentSubtotal))} if paid early.`,
      evidence: {
        source: "term",
        ref: "Early-payment discount",
        previousValue: termText.earlyPay(p),
        currentValue: termText.earlyPay(c),
        formula: `${p.earlyPaymentDiscountPct}% × ${money(totals.currentSubtotal)}`,
      },
      negotiation: {
        ask: "Ask to keep the early-payment discount, or to convert it into an equivalent reduction on the unit prices.",
        rationale: "The discount was part of the effective price and disappearing terms raise the real cost.",
      },
      quantifiedImpact: round2(((p.earlyPaymentDiscountPct ?? 0) / 100) * totals.currentSubtotal),
    });
  }

  if (c.leadTimeDays !== null && p.leadTimeDays !== null && c.leadTimeDays > p.leadTimeDays) {
    seeds.push({
      code: "LEAD_TIME_EXTENDED",
      category: "TERMS",
      severity: "LOW",
      title: `Lead time extended from ${p.leadTimeDays} to ${c.leadTimeDays} days`,
      detail: `Delivery moved from ${termText.leadTime(p)} to ${termText.leadTime(c)} ` +
        `(${c.leadTimeDays - p.leadTimeDays} days later) while the late-delivery penalty ${c.lateDeliveryPenaltyPctPerWeek === null ? "was removed" : `fell to ${c.lateDeliveryPenaltyPctPerWeek}% per week`}.`,
      evidence: {
        source: "term",
        ref: "Lead time",
        previousValue: termText.leadTime(p),
        currentValue: termText.leadTime(c),
        formula: `${p.leadTimeDays} days → ${c.leadTimeDays} days`,
      },
      negotiation: {
        ask: "Ask for a confirmed delivery date in writing, with the original penalty for late delivery.",
        rationale: "A longer lead time with weaker penalties leaves the schedule unenforced.",
      },
      quantifiedImpact: null,
    });
  }

  if ((p.incoterms ?? null) !== (c.incoterms ?? null)) {
    seeds.push({
      code: "INCOTERMS_CHANGED",
      category: "TERMS",
      severity: "MEDIUM",
      title: `Incoterms changed to ${c.incoterms ?? "not stated"}`,
      detail: `Delivery terms moved from ${p.incoterms ?? "not stated"} to ${c.incoterms ?? "not stated"}. Who pays for carriage, insurance and duties changes with the Incoterm.`,
      evidence: {
        source: "term",
        ref: "Incoterms",
        previousValue: p.incoterms ?? null,
        currentValue: c.incoterms ?? null,
        formula: null,
      },
      negotiation: {
        ask: "Confirm the Incoterm in writing and which party pays carriage, insurance and import duties.",
        rationale: "The delivered cost is not comparable across different Incoterms.",
      },
      quantifiedImpact: null,
    });
  }

  if (previous.vendor.trim().toLowerCase() !== current.vendor.trim().toLowerCase()) {
    seeds.push({
      code: "VENDOR_CHANGED",
      category: "DATA",
      severity: "MEDIUM",
      title: "The two documents come from different vendors",
      detail: `The previous quote is from ${previous.vendor} and the current quote is from ${current.vendor}. A like-for-like price comparison across suppliers is only indicative unless specifications are identical.`,
      evidence: {
        source: "quote",
        ref: "Vendor",
        previousValue: previous.vendor,
        currentValue: current.vendor,
        formula: null,
      },
      negotiation: {
        ask: "Confirm that both quotes are for the same specification before using the comparison to negotiate.",
        rationale: "Cross-supplier comparisons are only valid on identical specifications.",
      },
      quantifiedImpact: null,
    });
  }

  /* ---- data quality ---- */
  const missing: string[] = [];
  if (c.lateDeliveryPenaltyPctPerWeek === null) missing.push("late-delivery penalty");
  if (c.warrantyMonths === null) missing.push("warranty");
  if (c.priceValidityDays === null) missing.push("price validity");
  if (missing.length > 0) {
    seeds.push({
      code: "TERMS_NOT_STATED",
      category: "DATA",
      severity: "LOW",
      title: `Missing terms: ${missing.join(", ")}`,
      detail: `The revised quote does not state ${missing.join(", ")}. No value was assumed for these fields.`,
      evidence: {
        source: "term",
        ref: "Missing terms",
        previousValue: null,
        currentValue: null,
        formula: null,
      },
      negotiation: {
        ask: `Ask ${current.vendor} to state ${missing.join(" and ")} on the quote before signature.`,
        rationale: "Unstated terms cannot be enforced and cannot be compared.",
      },
      quantifiedImpact: null,
    });
  }

  return seeds
    .map((seed, index) => ({
      ...seed,
      id: `${seed.code}-${index + 1}`,
      quantifiedImpact: seed.quantifiedImpact ?? null,
    }))
    .sort((a, b) => {
      const sev = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
      if (sev !== 0) return sev;
      return Math.abs(b.quantifiedImpact ?? 0) - Math.abs(a.quantifiedImpact ?? 0);
    });
}

/* ------------------------------------------------------------------ build */

export function compareQuotes(input: CompareInput): ComparisonResult {
  const { previous, current, policy, buyer } = input;
  const currency = current.currency;
  const lines = buildLines(previous, current, currency);
  const totals = buildTotals(previous, current, lines);
  const terms = buildTerms(previous, current, policy);
  const flags = buildFlags(input, lines, totals);

  const negotiationPoints: NegotiationNote[] = [];
  const seen = new Set<string>();
  for (const flag of flags) {
    if (!flag.negotiation) continue;
    const key = flag.negotiation.ask.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    negotiationPoints.push(flag.negotiation);
  }

  const high = flags.filter((f) => f.severity === "HIGH").length;
  const medium = flags.filter((f) => f.severity === "MEDIUM").length;
  const low = flags.filter((f) => f.severity === "LOW").length;
  const info = flags.filter((f) => f.severity === "INFO").length;

  const recommendedAction: ComparisonResult["poSummary"]["recommendedAction"] =
    high > 0 ? "hold" : medium > 0 ? "proceed_with_notes" : "proceed";
  const actionReason =
    high > 0
      ? `${high} high-severity item${high === 1 ? "" : "s"} need written confirmation from the supplier before a purchase order is released.`
      : medium > 0
        ? `${medium} item${medium === 1 ? "" : "s"} should be confirmed in writing; no high-severity exposure was found.`
        : "No item exceeded the buyer review thresholds.";

  const poSummary: ComparisonResult["poSummary"] = {
    vendor: current.vendor,
    quoteId: current.quoteId,
    issuedAt: current.issuedAt,
    currency,
    lineCount: current.lines.length,
    currentSubtotal: totals.currentSubtotal,
    priceEffect: totals.likeForLikeDelta,
    recommendedAction,
    actionReason,
    keyTerms: [
      { label: "Incoterms", value: current.terms.incoterms ?? "not stated" },
      { label: "Payment terms", value: termText.paymentDays(current.terms) },
      { label: "Advance payment", value: termText.advance(current.terms) },
      { label: "Late-delivery penalty", value: termText.penalty(current.terms) },
      { label: "Penalty cap", value: termText.penaltyCap(current.terms) },
      { label: "Warranty", value: termText.warranty(current.terms) },
      { label: "Price validity", value: termText.validity(current.terms) },
      { label: "Lead time", value: termText.leadTime(current.terms) },
      { label: "Freight", value: termText.freight(current.terms) },
    ],
  };

  const absPct = (rate: number | null) => `${(Math.abs(rate ?? 0) * 100).toFixed(1)}%`;
  const scopeNote =
    totals.delta < 0 && totals.likeForLikeDelta > 0
      ? `The headline total fell ${absPct(totals.changePct)}, but on the same scope prices rose ${absPct(totals.likeForLikeChangePct)} — the decrease comes from buying less.`
      : `Same-scope prices moved ${absPct(totals.likeForLikeChangePct)} (${formatSignedMoney(totals.likeForLikeDelta, currency)}).`;

  const headline =
    `${current.vendor} ${current.quoteId}: total ${formatMoney(totals.currentSubtotal, currency)} ` +
    `(${formatSignedMoney(totals.delta, currency)}, ${formatPct(totals.changePct)} vs ${previous.quoteId}). ${scopeNote} ` +
    `${high + medium} item${high + medium === 1 ? "" : "s"} need confirmation.`;

  const emailDraft = buildEmailDraft({
    previous,
    current,
    totals,
    flags,
    buyer,
  });

  const hashSource = JSON.stringify({
    previous,
    current,
    policy,
    lines: lines.map((l) => [l.key, l.status, l.previousUnitPrice, l.currentUnitPrice, l.currentQty]),
    totals,
    flags: flags.map((f) => [f.code, f.severity, f.evidence.ref]),
  });

  return {
    previous,
    current,
    policy,
    totals,
    lines,
    terms,
    flags,
    negotiationPoints,
    poSummary,
    emailDraft,
    summary: {
      high,
      medium,
      low,
      info,
      total: flags.length,
      quantifiedImpact: totals.likeForLikeDelta,
      headline,
    },
    meta: {
      engineVersion: ENGINE_VERSION,
      mathBy: "code",
      llmUsedFor: [],
      determinismHash: stableHash(hashSource),
      generatedAt: new Date().toISOString(),
    },
  };
}
