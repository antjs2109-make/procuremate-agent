/**
 * Synthetic sample quotes for the public demo and the agent.
 *
 * Both documents are fictional. They are fixed inputs: the same request returns
 * the same numbers on every run, which is what the "Run again" check proves.
 *
 * Story: a repeat order for assembly tools. The revised quote's headline total
 * is lower, but unit prices, freight, advance payment, penalty, warranty and
 * validity all moved the wrong way — the case the review is built to catch.
 */

import type { BuyerProfile, QuoteDocument } from "./types";

export const SAMPLE_PREVIOUS: QuoteDocument = {
  quoteId: "Q-2026-014",
  vendor: "Meridian Industrial Supply",
  issuedAt: "2026-06-12",
  validUntil: "2026-09-10",
  currency: "USD",
  contactName: "Sofia Alvarez",
  notes: "Synthetic sample data for the ProcureMate demo. Not a real supplier quote.",
  lines: [
    {
      sku: "TL-450",
      description: "Precision torque wrench, 20–200 N·m",
      unit: "ea",
      quantity: 24,
      unitPrice: 385,
      amount: 9240,
    },
    {
      sku: "SC-220",
      description: "Torque calibration stand",
      unit: "ea",
      quantity: 6,
      unitPrice: 1240,
      amount: 7440,
    },
    {
      sku: "CB-115",
      description: "Torque sensor cable, 5 m",
      unit: "ea",
      quantity: 48,
      unitPrice: 42.5,
      amount: 2040,
    },
    {
      sku: "PM-100",
      description: "Preventive maintenance kit (annual)",
      unit: "set",
      quantity: 12,
      unitPrice: 96,
      amount: 1152,
    },
  ],
  statedTotal: 19872,
  terms: {
    incoterms: "DAP",
    paymentDays: 30,
    advancePaymentPct: 0,
    earlyPaymentDiscountPct: 2,
    lateDeliveryPenaltyPctPerWeek: 0.5,
    lateDeliveryPenaltyCapPct: 10,
    warrantyMonths: 24,
    priceValidityDays: 90,
    leadTimeDays: 45,
    minimumOrderQty: 1,
    freightIncluded: true,
  },
};

export const SAMPLE_CURRENT: QuoteDocument = {
  quoteId: "Q-2026-041",
  vendor: "Meridian Industrial Supply",
  issuedAt: "2026-12-12",
  validUntil: "2027-01-11",
  currency: "USD",
  contactName: "Sofia Alvarez",
  notes: "Synthetic sample data for the ProcureMate demo. Not a real supplier quote.",
  lines: [
    {
      sku: "TL-450",
      description: "Precision torque wrench, 20–200 N·m",
      unit: "ea",
      quantity: 24,
      unitPrice: 405,
      amount: 9720,
    },
    {
      sku: "SC-220",
      description: "Torque calibration stand",
      unit: "ea",
      quantity: 6,
      unitPrice: 1310,
      amount: 7860,
    },
    {
      sku: "CB-115",
      description: "Torque sensor cable, 5 m",
      unit: "ea",
      quantity: 36,
      unitPrice: 42.5,
      // Stated amount differs from 36 × 42.50 = 1,530.00 on purpose:
      // the review shows a supplier arithmetic error as a flag.
      amount: 1630,
    },
    {
      description: "Freight and handling surcharge",
      unit: "lot",
      quantity: 1,
      unitPrice: 480,
      amount: 480,
    },
  ],
  statedTotal: 19690,
  terms: {
    incoterms: "DAP",
    paymentDays: 30,
    advancePaymentPct: 30,
    earlyPaymentDiscountPct: null,
    lateDeliveryPenaltyPctPerWeek: 0.25,
    lateDeliveryPenaltyCapPct: 5,
    warrantyMonths: 12,
    priceValidityDays: 30,
    leadTimeDays: 60,
    minimumOrderQty: 1,
    freightIncluded: false,
  },
};

/**
 * Messy real-world sample (added in v2, from peer feedback on v1).
 *
 * Re-typed from a supplier email rather than a clean quote system:
 * - two lines have no SKU (matched by description only)
 * - one line's stated amount does not equal quantity × unit price
 * - a "VAT 10%" line was added on the revision
 * - most commercial terms, the validity date and the stated total are missing
 *
 * Synthetic data; not a real supplier quote.
 */
export const MESSY_PREVIOUS: QuoteDocument = {
  quoteId: "E-2026-118",
  vendor: "Northwind Fasteners BV",
  issuedAt: "2026-09-01",
  validUntil: "2026-11-30",
  currency: "EUR",
  contactName: "J. de Vries",
  notes: "Synthetic messy sample for the ProcureMate demo. Not a real supplier quote.",
  lines: [
    {
      sku: "BX-100",
      description: "Stainless hex bolt M8, box of 100",
      unit: "box",
      quantity: 20,
      unitPrice: 18.5,
      amount: 370,
    },
    {
      sku: "WS-250",
      description: "Wide washer M8, box of 250",
      unit: "box",
      quantity: 10,
      unitPrice: 12.0,
      amount: 120,
    },
    {
      description: "Nylon lock nut M8, box of 100",
      unit: "box",
      quantity: 15,
      unitPrice: 9.8,
      amount: 147,
    },
    {
      sku: "HD-50",
      description: "Hex key set, 1.5–10 mm",
      unit: "set",
      quantity: 5,
      unitPrice: 24,
      amount: 120,
    },
  ],
  statedTotal: 757,
  terms: {
    incoterms: "EXW",
    paymentDays: 30,
    advancePaymentPct: 0,
    earlyPaymentDiscountPct: null,
    lateDeliveryPenaltyPctPerWeek: null,
    lateDeliveryPenaltyCapPct: null,
    warrantyMonths: 12,
    priceValidityDays: 90,
    leadTimeDays: 21,
    minimumOrderQty: 1,
    freightIncluded: false,
  },
};

export const MESSY_CURRENT: QuoteDocument = {
  quoteId: "E-2027-003",
  vendor: "Northwind Fasteners BV",
  issuedAt: "2026-12-15",
  currency: "EUR",
  contactName: "J. de Vries",
  notes: "Synthetic messy sample for the ProcureMate demo. Not a real supplier quote.",
  lines: [
    {
      sku: "BX-100",
      description: "Stainless hex bolt M8, box of 100 (rev B)",
      unit: "box",
      quantity: 20,
      unitPrice: 20.5,
      amount: 410,
    },
    {
      sku: "WS-250",
      description: "Wide washer M8, box of 250",
      unit: "box",
      quantity: 10,
      unitPrice: 13.0,
      amount: 130,
    },
    {
      description: "Nylon lock nut M8, box of 100",
      unit: "box",
      quantity: 20,
      unitPrice: 9.8,
      amount: 206,
    },
    {
      sku: "HD-50",
      description: "Hex key set, 1.5–10 mm",
      unit: "set",
      quantity: 5,
      unitPrice: 24,
      // Stated amount differs from 5 × 24 = 120 — supplier arithmetic error.
      amount: 130,
    },
    {
      description: "VAT 10%",
      unit: "lot",
      quantity: 1,
      unitPrice: 87.6,
      amount: 87.6,
    },
  ],
  statedTotal: null,
  terms: {
    incoterms: null,
    paymentDays: 30,
    advancePaymentPct: null,
    earlyPaymentDiscountPct: null,
    lateDeliveryPenaltyPctPerWeek: null,
    lateDeliveryPenaltyCapPct: null,
    warrantyMonths: null,
    priceValidityDays: null,
    leadTimeDays: null,
    minimumOrderQty: null,
    freightIncluded: null,
  },
};

export const SAMPLE_BUYER: BuyerProfile = {
  company: "Cobalt Manufacturing",
  senderName: "Jordan Ellis",
  senderTitle: "Procurement Manager",
  contactEmail: "purchasing@cobalt-mfg.example",
  replyDays: 7,
  todayISO: "2026-12-18",
};

export const SAMPLE_APP_URL = "http://localhost:3000/review?sample=1";
