import type { BuyerPolicy, QuoteTerms } from "./types";

/**
 * Default review thresholds used by the public demo and the agent.
 * These are the buyer's own purchasing rules, not legal requirements.
 */
export const DEFAULT_POLICY: BuyerPolicy = {
  maxUnitPriceIncreasePct: 3,
  maxLikeForLikeIncreasePct: 2,
  minLatePenaltyPctPerWeek: 0.5,
  minLatePenaltyCapPct: 10,
  maxAdvancePaymentPct: 0,
  minWarrantyMonths: 24,
  minPriceValidityDays: 60,
  requireFreightIncluded: true,
};

const nope = "not stated";

export const termText = {
  paymentDays: (t: QuoteTerms) => (t.paymentDays === null ? nope : `Net ${t.paymentDays}`),
  advance: (t: QuoteTerms) =>
    t.advancePaymentPct === null || t.advancePaymentPct === 0 ? "None" : `${t.advancePaymentPct}% of order value`,
  penalty: (t: QuoteTerms) =>
    t.lateDeliveryPenaltyPctPerWeek === null ? nope : `${t.lateDeliveryPenaltyPctPerWeek}% of order value per week`,
  penaltyCap: (t: QuoteTerms) =>
    t.lateDeliveryPenaltyCapPct === null ? nope : `${t.lateDeliveryPenaltyCapPct}% of order value`,
  warranty: (t: QuoteTerms) => (t.warrantyMonths === null ? nope : `${t.warrantyMonths} months`),
  validity: (t: QuoteTerms) => (t.priceValidityDays === null ? nope : `${t.priceValidityDays} days`),
  leadTime: (t: QuoteTerms) => (t.leadTimeDays === null ? nope : `${t.leadTimeDays} days`),
  freight: (t: QuoteTerms) =>
    t.freightIncluded === null ? nope : t.freightIncluded ? "Included" : "Not included",
  earlyPay: (t: QuoteTerms) =>
    t.earlyPaymentDiscountPct === null || t.earlyPaymentDiscountPct === undefined
      ? "None"
      : `${t.earlyPaymentDiscountPct}% early-payment discount`,
  moq: (t: QuoteTerms) => (t.minimumOrderQty === null || t.minimumOrderQty === undefined ? nope : `${t.minimumOrderQty}`),
};

export const policyLines = {
  unitPrice: (p: BuyerPolicy) => `Buyer policy: repeat-quote unit price increase no more than ${p.maxUnitPriceIncreasePct}%`,
  total: (p: BuyerPolicy) => `Buyer policy: like-for-like total increase no more than ${p.maxLikeForLikeIncreasePct}%`,
  penalty: (p: BuyerPolicy) =>
    `Buyer policy: late-delivery penalty at least ${p.minLatePenaltyPctPerWeek}% of order value per week`,
  penaltyCap: (p: BuyerPolicy) => `Buyer policy: penalty cap at least ${p.minLatePenaltyCapPct}% of order value`,
  advance: (p: BuyerPolicy) =>
    p.maxAdvancePaymentPct === 0
      ? "Buyer policy: no advance payment before delivery"
      : `Buyer policy: advance payment no more than ${p.maxAdvancePaymentPct}% of order value`,
  warranty: (p: BuyerPolicy) => `Buyer policy: minimum ${p.minWarrantyMonths}-month warranty`,
  validity: (p: BuyerPolicy) => `Buyer policy: quotes valid for at least ${p.minPriceValidityDays} days`,
  freight: () => "Buyer policy: freight included in the quoted price",
};
