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

export const SAMPLE_BUYER: BuyerProfile = {
  company: "Cobalt Manufacturing",
  senderName: "Jordan Ellis",
  senderTitle: "Procurement Manager",
  contactEmail: "purchasing@cobalt-mfg.example",
  replyDays: 7,
  todayISO: "2026-12-18",
};

export const SAMPLE_APP_URL = "http://localhost:3000/review?sample=1";
