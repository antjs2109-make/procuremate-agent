/**
 * ProcureMate Agent — Supplier Quote Review
 * Comparison domain types (English submission layer).
 *
 * The numerical primitives (percentage change, stable hashing) are imported from
 * the pre-existing engine in `lib/engine/calc.ts`. Nothing in this module lets an
 * LLM produce or alter a number: every value below is produced by application
 * logic from the two input documents.
 */

export type Severity = "HIGH" | "MEDIUM" | "LOW" | "INFO";

export type LineStatus =
  | "unchanged"
  | "increased"
  | "decreased"
  | "new"
  | "removed"
  | "quantity_changed";

export interface QuoteLine {
  /** Supplier part number. Optional; the description is the fallback key. */
  sku?: string;
  description: string;
  /** Unit of measure as printed on the quote, e.g. "ea", "set", "lot". */
  unit: string;
  quantity: number;
  unitPrice: number;
  /** Extended amount as stated by the supplier, if the document shows one. */
  amount?: number;
}

export interface QuoteTerms {
  incoterms?: string | null;
  /** Net payment days, e.g. 30 for "Net 30" (informational). */
  paymentDays: number | null;
  /** Advance payment required before production, in percent of order value. */
  advancePaymentPct: number | null;
  /** Early-payment discount in percent, e.g. 2 for "2/10 net 30". */
  earlyPaymentDiscountPct?: number | null;
  /** Late-delivery penalty in percent of order value per week. */
  lateDeliveryPenaltyPctPerWeek: number | null;
  /** Cap on the late-delivery penalty, in percent of order value. */
  lateDeliveryPenaltyCapPct: number | null;
  warrantyMonths: number | null;
  priceValidityDays: number | null;
  leadTimeDays: number | null;
  minimumOrderQty?: number | null;
  freightIncluded: boolean | null;
}

export interface QuoteDocument {
  quoteId: string;
  vendor: string;
  issuedAt: string;
  validUntil?: string | null;
  currency: string;
  lines: QuoteLine[];
  terms: QuoteTerms;
  /** Total as stated by the supplier, if the document shows one. */
  statedTotal?: number | null;
  contactName?: string | null;
  notes?: string | null;
}

/** The buyer's own review thresholds. Not legal advice — internal purchasing rules. */
export interface BuyerPolicy {
  maxUnitPriceIncreasePct: number;
  maxLikeForLikeIncreasePct: number;
  minLatePenaltyPctPerWeek: number;
  minLatePenaltyCapPct: number;
  /** Highest advance payment the buyer accepts, in percent of order value. */
  maxAdvancePaymentPct: number;
  minWarrantyMonths: number;
  minPriceValidityDays: number;
  requireFreightIncluded: boolean;
}

export interface BuyerProfile {
  company: string;
  senderName: string;
  senderTitle: string;
  contactEmail?: string;
  replyDays?: number;
  /** Review date, ISO YYYY-MM-DD. Used only for the reply-by date in the draft. */
  todayISO: string;
}

export interface Evidence {
  source: "line" | "term" | "total" | "quote";
  /** Human-readable reference, e.g. "Line 1 · TL-450" or "Payment terms". */
  ref: string;
  previousValue: string | null;
  currentValue: string | null;
  formula: string | null;
}

export interface NegotiationNote {
  ask: string;
  rationale: string;
}

export interface RiskFlag {
  id: string;
  code: string;
  category: "PRICE" | "TERMS" | "SCOPE" | "DATA";
  severity: Severity;
  title: string;
  detail: string;
  evidence: Evidence;
  negotiation: NegotiationNote | null;
  /** Money impact of this flag when it can be quantified without assumptions. */
  quantifiedImpact: number | null;
}

export interface LineDiff {
  key: string;
  description: string;
  unit: string;
  status: LineStatus;
  previousQty: number | null;
  currentQty: number | null;
  previousUnitPrice: number | null;
  currentUnitPrice: number | null;
  unitPriceDelta: number | null;
  unitPriceChangePct: number | null;
  previousAmount: number | null;
  currentAmount: number | null;
  amountDelta: number | null;
  formula: string;
  arithmetic: { stated: number; computed: number; diff: number } | null;
}

export interface TermsDiff {
  field: string;
  label: string;
  previous: string;
  current: string;
  change: "worse" | "better" | "same";
  policyLine: string | null;
}

export interface ComparisonTotals {
  currency: string;
  previousSubtotal: number;
  currentSubtotal: number;
  delta: number;
  changePct: number | null;
  /** Current quantities priced at previous unit prices; new lines at their current amount. */
  likeForLikeBaseline: number;
  likeForLikeDelta: number;
  likeForLikeChangePct: number | null;
  /** Change caused only by scope (added, removed or reduced quantities). */
  scopeDelta: number;
  computedVsStated: { computed: number; stated: number | null; diff: number | null } | null;
}

export interface PoSummary {
  vendor: string;
  quoteId: string;
  issuedAt: string;
  currency: string;
  lineCount: number;
  currentSubtotal: number;
  priceEffect: number;
  recommendedAction: "hold" | "proceed_with_notes" | "proceed";
  actionReason: string;
  keyTerms: { label: string; value: string }[];
}

export interface EmailDraft {
  subject: string;
  body: string;
  citedFlags: string[];
  replyBy: string;
}

export interface ComparisonResult {
  previous: QuoteDocument;
  current: QuoteDocument;
  policy: BuyerPolicy;
  totals: ComparisonTotals;
  lines: LineDiff[];
  terms: TermsDiff[];
  flags: RiskFlag[];
  negotiationPoints: NegotiationNote[];
  poSummary: PoSummary;
  emailDraft: EmailDraft;
  summary: {
    high: number;
    medium: number;
    low: number;
    info: number;
    total: number;
    quantifiedImpact: number;
    headline: string;
  };
  meta: {
    engineVersion: string;
    mathBy: "code";
    llmUsedFor: string[];
    determinismHash: string;
    generatedAt: string;
  };
}

export type CompareErrorCode =
  | "EMPTY_INPUT"
  | "INVALID_JSON"
  | "MISSING_FIELD"
  | "INVALID_NUMBER"
  | "CURRENCY_MISMATCH"
  | "DUPLICATE_LINE"
  | "NO_LINES"
  | "TOO_MANY_LINES";

export interface CompareError {
  code: CompareErrorCode;
  message: string;
  field?: string;
}
