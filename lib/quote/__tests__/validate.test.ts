import { describe, expect, it } from "vitest";

import { DEFAULT_POLICY } from "@/lib/quote/policy";
import { SAMPLE_BUYER, SAMPLE_CURRENT, SAMPLE_PREVIOUS } from "@/lib/quote/samples";
import { MAX_LINES, validateCompareRequest } from "@/lib/quote/validate";

const today = "2026-12-18";

const request = (overrides: Record<string, unknown> = {}) => ({
  previous: SAMPLE_PREVIOUS,
  current: SAMPLE_CURRENT,
  buyer: SAMPLE_BUYER,
  ...overrides,
});

const errorCode = (body: unknown) => {
  const result = validateCompareRequest(body, { todayISO: today });
  return result.ok ? null : result.error.code;
};

describe("validateCompareRequest", () => {
  it("accepts the sample pair and fills defaults", () => {
    const result = validateCompareRequest(request(), { todayISO: today });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.previous.quoteId).toBe("Q-2026-014");
    expect(result.current.quoteId).toBe("Q-2026-041");
    expect(result.policy).toEqual(DEFAULT_POLICY);
    expect(result.buyer.company).toBe("Cobalt Manufacturing");
  });

  it("accepts numbers sent as formatted strings", () => {
    const result = validateCompareRequest(
      request({
        current: {
          ...SAMPLE_CURRENT,
          lines: [{ sku: "TL-450", description: "Wrench", unit: "ea", quantity: "24", unitPrice: "$405.00" }],
        },
      }),
      { todayISO: today },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.current.lines[0].quantity).toBe(24);
    expect(result.current.lines[0].unitPrice).toBe(405);
  });

  it("rejects non-object input", () => {
    expect(errorCode(null)).toBe("EMPTY_INPUT");
    expect(errorCode("compare my quotes")).toBe("EMPTY_INPUT");
  });

  it("rejects a missing quote", () => {
    expect(errorCode({ current: SAMPLE_CURRENT })).toBe("MISSING_FIELD");
    expect(errorCode({ previous: SAMPLE_PREVIOUS })).toBe("MISSING_FIELD");
  });

  it("requires at least one line item", () => {
    expect(errorCode(request({ current: { ...SAMPLE_CURRENT, lines: [] } }))).toBe("NO_LINES");
  });

  it("limits the number of lines", () => {
    const lines = Array.from({ length: MAX_LINES + 1 }, (_, i) => ({
      description: `Item ${i}`,
      unit: "ea",
      quantity: 1,
      unitPrice: 1,
    }));
    expect(errorCode(request({ current: { ...SAMPLE_CURRENT, lines } }))).toBe("TOO_MANY_LINES");
  });

  it("rejects duplicate lines so totals cannot double count", () => {
    const lines = [
      { sku: "TL-450", description: "Wrench", unit: "ea", quantity: 1, unitPrice: 10 },
      { sku: "tl-450", description: "Wrench again", unit: "ea", quantity: 2, unitPrice: 10 },
    ];
    expect(errorCode(request({ current: { ...SAMPLE_CURRENT, lines } }))).toBe("DUPLICATE_LINE");
  });

  it("rejects a currency mismatch instead of applying an exchange rate", () => {
    expect(errorCode(request({ current: { ...SAMPLE_CURRENT, currency: "EUR" } }))).toBe("CURRENCY_MISMATCH");
  });

  it("rejects invalid numbers with the field name", () => {
    const result = validateCompareRequest(
      request({ current: { ...SAMPLE_CURRENT, lines: [{ description: "Wrench", unit: "ea", quantity: 0, unitPrice: 10 }] } }),
      { todayISO: today },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("INVALID_NUMBER");
    expect(result.error.field).toBe("current.lines[0].quantity");
  });

  it("rejects a malformed currency code", () => {
    expect(errorCode(request({ current: { ...SAMPLE_CURRENT, currency: "DOLLARS" } }))).toBe("INVALID_NUMBER");
  });

  it("accepts a partial policy and keeps defaults for the rest", () => {
    const result = validateCompareRequest(request({ policy: { maxUnitPriceIncreasePct: 7 } }), { todayISO: today });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.policy.maxUnitPriceIncreasePct).toBe(7);
    expect(result.policy.maxLikeForLikeIncreasePct).toBe(DEFAULT_POLICY.maxLikeForLikeIncreasePct);
  });
});
