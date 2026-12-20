/**
 * Input validation for quote comparison requests.
 *
 * The agent and the web app both send JSON; this module is the single gate.
 * Values are never guessed: a malformed field returns a specific error code so
 * the caller can show what to fix instead of producing a wrong comparison.
 */

import { DEFAULT_POLICY } from "./policy";
import type {
  BuyerPolicy,
  BuyerProfile,
  CompareError,
  QuoteDocument,
  QuoteLine,
  QuoteTerms,
} from "./types";

export const MAX_LINES = 200;

type Raw = Record<string, unknown>;

export type ValidationResult =
  | { ok: true; previous: QuoteDocument; current: QuoteDocument; policy: BuyerPolicy; buyer: BuyerProfile }
  | { ok: false; error: CompareError };

const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);

class Invalid extends Error {
  constructor(
    readonly code: CompareError["code"],
    message: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

function num(value: unknown, field: string, opts: { min?: number; nullable?: boolean; integer?: boolean } = {}): number | null {
  if (value === null || value === undefined || value === "") {
    if (opts.nullable) return null;
    throw new Invalid("MISSING_FIELD", `${field} is required.`, field);
  }
  let parsed: number;
  if (typeof value === "number") {
    parsed = value;
  } else if (typeof value === "string" && value.replace(/[,\s$]/g, "") !== "" && Number.isFinite(Number(value.replace(/[,\s$]/g, "")))) {
    parsed = Number(value.replace(/[,\s$]/g, ""));
  } else {
    throw new Invalid("INVALID_NUMBER", `${field} must be a number.`, field);
  }
  if (!Number.isFinite(parsed)) throw new Invalid("INVALID_NUMBER", `${field} must be a finite number.`, field);
  if (opts.integer && !Number.isInteger(parsed)) throw new Invalid("INVALID_NUMBER", `${field} must be a whole number.`, field);
  if (opts.min !== undefined && parsed < opts.min) {
    throw new Invalid("INVALID_NUMBER", `${field} must be ${opts.min} or more.`, field);
  }
  return parsed;
}

function str(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Invalid("MISSING_FIELD", `${field} is required.`, field);
  }
  return value.trim();
}

function bool(value: unknown, field: string): boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value;
  if (value === "true" || value === "false") return value === "true";
  throw new Invalid("INVALID_NUMBER", `${field} must be true or false.`, field);
}

function parseTerms(raw: unknown, prefix: string): QuoteTerms {
  const terms = isObject(raw) ? raw : {};
  const termsObj = terms as Raw;
  return {
    incoterms: typeof termsObj.incoterms === "string" ? termsObj.incoterms : null,
    paymentDays: num(termsObj.paymentDays, `${prefix}.paymentDays`, { min: 0, nullable: true, integer: true }),
    advancePaymentPct: num(termsObj.advancePaymentPct, `${prefix}.advancePaymentPct`, { min: 0, nullable: true }),
    earlyPaymentDiscountPct: num(termsObj.earlyPaymentDiscountPct, `${prefix}.earlyPaymentDiscountPct`, {
      min: 0,
      nullable: true,
    }),
    lateDeliveryPenaltyPctPerWeek: num(termsObj.lateDeliveryPenaltyPctPerWeek, `${prefix}.lateDeliveryPenaltyPctPerWeek`, {
      min: 0,
      nullable: true,
    }),
    lateDeliveryPenaltyCapPct: num(termsObj.lateDeliveryPenaltyCapPct, `${prefix}.lateDeliveryPenaltyCapPct`, {
      min: 0,
      nullable: true,
    }),
    warrantyMonths: num(termsObj.warrantyMonths, `${prefix}.warrantyMonths`, { min: 0, nullable: true, integer: true }),
    priceValidityDays: num(termsObj.priceValidityDays, `${prefix}.priceValidityDays`, {
      min: 1,
      nullable: true,
      integer: true,
    }),
    leadTimeDays: num(termsObj.leadTimeDays, `${prefix}.leadTimeDays`, { min: 0, nullable: true, integer: true }),
    minimumOrderQty: num(termsObj.minimumOrderQty, `${prefix}.minimumOrderQty`, { min: 0, nullable: true }),
    freightIncluded: bool(termsObj.freightIncluded, `${prefix}.freightIncluded`),
  };
}

function lineKey(line: QuoteLine): string {
  return (line.sku?.trim() ? line.sku.trim().toUpperCase() : line.description.trim().toLowerCase());
}

function parseQuote(raw: unknown, label: "previous" | "current"): QuoteDocument {
  if (!isObject(raw)) {
    throw new Invalid("MISSING_FIELD", `The ${label} quote object is required.`, label);
  }
  const doc = raw as Raw;
  const currency = str(doc.currency, `${label}.currency`).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new Invalid("INVALID_NUMBER", `${label}.currency must be a 3-letter code such as USD.`, `${label}.currency`);
  }

  const rawLines = doc.lines;
  if (!Array.isArray(rawLines) || rawLines.length === 0) {
    throw new Invalid("NO_LINES", `The ${label} quote needs at least one line item.`, `${label}.lines`);
  }
  if (rawLines.length > MAX_LINES) {
    throw new Invalid("TOO_MANY_LINES", `A quote can contain at most ${MAX_LINES} line items.`, `${label}.lines`);
  }

  const seen = new Set<string>();
  const lines: QuoteLine[] = rawLines.map((entry, i) => {
    if (!isObject(entry)) throw new Invalid("MISSING_FIELD", `${label}.lines[${i}] must be an object.`, `${label}.lines[${i}]`);
    const line = entry as Raw;
    const parsed: QuoteLine = {
      description: str(line.description, `${label}.lines[${i}].description`),
      unit: typeof line.unit === "string" && line.unit.trim() ? line.unit.trim() : "ea",
      quantity: num(line.quantity, `${label}.lines[${i}].quantity`, { min: 0 } ) as number,
      unitPrice: num(line.unitPrice, `${label}.lines[${i}].unitPrice`, { min: 0 }) as number,
      sku: typeof line.sku === "string" && line.sku.trim() ? line.sku.trim() : undefined,
      amount: num(line.amount, `${label}.lines[${i}].amount`, { min: 0, nullable: true }) ?? undefined,
    };
    if (parsed.quantity <= 0) {
      throw new Invalid("INVALID_NUMBER", `${label}.lines[${i}].quantity must be greater than 0.`, `${label}.lines[${i}].quantity`);
    }
    const key = lineKey(parsed);
    if (seen.has(key)) {
      throw new Invalid(
        "DUPLICATE_LINE",
        `${label}.lines has more than one row for "${parsed.sku ?? parsed.description}". Combine them into one line first.`,
        `${label}.lines[${i}]`,
      );
    }
    seen.add(key);
    return parsed;
  });

  return {
    quoteId: str(doc.quoteId, `${label}.quoteId`),
    vendor: str(doc.vendor, `${label}.vendor`),
    issuedAt: str(doc.issuedAt, `${label}.issuedAt`),
    validUntil: typeof doc.validUntil === "string" ? doc.validUntil : null,
    currency,
    lines,
    terms: parseTerms(doc.terms, `${label}.terms`),
    statedTotal: num(doc.statedTotal, `${label}.statedTotal`, { min: 0, nullable: true }),
    contactName: typeof doc.contactName === "string" ? doc.contactName : null,
    notes: typeof doc.notes === "string" ? doc.notes : null,
  };
}

export function parsePolicy(raw: unknown): BuyerPolicy {
  if (raw === undefined || raw === null) return { ...DEFAULT_POLICY };
  if (!isObject(raw)) throw new Invalid("MISSING_FIELD", "policy must be an object.", "policy");
  const p = raw as Raw;
  type NumericPolicyKey = Exclude<keyof BuyerPolicy, "requireFreightIncluded">;
  const pick = (field: NumericPolicyKey): number => {
    const v = num(p[field], `policy.${field}`, { min: 0, nullable: true });
    return v === null ? DEFAULT_POLICY[field] : v;
  };
  return {
    maxUnitPriceIncreasePct: pick("maxUnitPriceIncreasePct"),
    maxLikeForLikeIncreasePct: pick("maxLikeForLikeIncreasePct"),
    minLatePenaltyPctPerWeek: pick("minLatePenaltyPctPerWeek"),
    minLatePenaltyCapPct: pick("minLatePenaltyCapPct"),
    maxAdvancePaymentPct: pick("maxAdvancePaymentPct"),
    minWarrantyMonths: pick("minWarrantyMonths"),
    minPriceValidityDays: pick("minPriceValidityDays"),
    requireFreightIncluded: typeof p.requireFreightIncluded === "boolean" ? p.requireFreightIncluded : DEFAULT_POLICY.requireFreightIncluded,
  };
}

const DEFAULT_BUYER: BuyerProfile = {
  company: "Your company",
  senderName: "Purchasing team",
  senderTitle: "Procurement",
  todayISO: new Date().toISOString().slice(0, 10),
  replyDays: 7,
};

export function parseBuyer(raw: unknown, fallbackToday: string): BuyerProfile {
  if (raw === undefined || raw === null) return { ...DEFAULT_BUYER, todayISO: fallbackToday };
  if (!isObject(raw)) throw new Invalid("MISSING_FIELD", "buyer must be an object.", "buyer");
  const b = raw as Raw;
  const today = typeof b.todayISO === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.todayISO) ? b.todayISO : fallbackToday;
  const replyDays = num(b.replyDays, "buyer.replyDays", { min: 1, nullable: true, integer: true });
  return {
    company: typeof b.company === "string" && b.company.trim() ? b.company.trim() : DEFAULT_BUYER.company,
    senderName: typeof b.senderName === "string" && b.senderName.trim() ? b.senderName.trim() : DEFAULT_BUYER.senderName,
    senderTitle: typeof b.senderTitle === "string" && b.senderTitle.trim() ? b.senderTitle.trim() : DEFAULT_BUYER.senderTitle,
    contactEmail: typeof b.contactEmail === "string" ? b.contactEmail : undefined,
    todayISO: today,
    replyDays: replyDays ?? DEFAULT_BUYER.replyDays,
  };
}

export function validateCompareRequest(
  body: unknown,
  options: { todayISO: string },
): ValidationResult {
  try {
    if (!isObject(body)) {
      throw new Invalid("EMPTY_INPUT", "Send a JSON object with previous and current quotes.");
    }
    const b = body as Raw;
    const previous = parseQuote(b.previous, "previous");
    const current = parseQuote(b.current, "current");
    if (previous.currency !== current.currency) {
      throw new Invalid(
        "CURRENCY_MISMATCH",
        `The quotes use different currencies (${previous.currency} vs ${current.currency}). Convert one quote first; this tool does not apply exchange rates.`,
        "currency",
      );
    }
    return {
      ok: true,
      previous,
      current,
      policy: parsePolicy(b.policy),
      buyer: parseBuyer(b.buyer, options.todayISO),
    };
  } catch (error) {
    if (error instanceof Invalid) {
      return { ok: false, error: { code: error.code, message: error.message, field: error.field } };
    }
    return { ok: false, error: { code: "INVALID_JSON", message: "Could not read the request as quote data." } };
  }
}
