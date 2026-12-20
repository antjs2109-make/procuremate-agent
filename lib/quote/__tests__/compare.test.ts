import { describe, expect, it } from "vitest";

import { compareQuotes, ENGINE_VERSION } from "@/lib/quote/compare";
import { DEFAULT_POLICY } from "@/lib/quote/policy";
import { SAMPLE_BUYER, SAMPLE_CURRENT, SAMPLE_PREVIOUS } from "@/lib/quote/samples";
import type { ComparisonResult, QuoteDocument } from "@/lib/quote/types";

const run = (overrides: Partial<{ previous: QuoteDocument; current: QuoteDocument; policy: typeof DEFAULT_POLICY }> = {}) =>
  compareQuotes({
    previous: overrides.previous ?? SAMPLE_PREVIOUS,
    current: overrides.current ?? SAMPLE_CURRENT,
    policy: overrides.policy ?? DEFAULT_POLICY,
    buyer: SAMPLE_BUYER,
  });

const flag = (result: ComparisonResult, code: string) => result.flags.filter((f) => f.code === code);
const line = (result: ComparisonResult, key: string) => result.lines.find((l) => l.key === key);

describe("compareQuotes — totals", () => {
  it("adds the line items of both quotes without relying on any stated total", () => {
    const result = run();
    expect(result.totals.previousSubtotal).toBe(19872);
    expect(result.totals.currentSubtotal).toBe(19590);
    expect(result.totals.delta).toBe(-282);
    expect(result.totals.changePct).toBeCloseTo(-282 / 19872, 10);
  });

  it("separates the price effect from the scope effect", () => {
    const { totals } = run();
    expect(totals.likeForLikeBaseline).toBe(18690);
    expect(totals.likeForLikeDelta).toBe(900);
    expect(totals.likeForLikeChangePct).toBeCloseTo(900 / 18690, 10);
    expect(totals.scopeDelta).toBe(-1182);
    expect(totals.scopeDelta + totals.likeForLikeDelta).toBe(totals.delta);
  });

  it("compares the stated total with the line-item total", () => {
    const { totals } = run();
    expect(totals.computedVsStated).toEqual({ computed: 19590, stated: 19690, diff: 100 });
  });

  it("returns the same determinism hash for the same input", () => {
    const a = run();
    const b = run();
    expect(a.meta.determinismHash).toBe(b.meta.determinismHash);
    expect(a.meta.mathBy).toBe("code");
    expect(a.meta.engineVersion).toBe(ENGINE_VERSION);
  });

  it("changes the determinism hash when a number changes", () => {
    const changed: QuoteDocument = {
      ...SAMPLE_CURRENT,
      lines: SAMPLE_CURRENT.lines.map((l) =>
        l.sku === "TL-450" ? { ...l, unitPrice: 406 } : l,
      ),
    };
    expect(run({ current: changed }).meta.determinismHash).not.toBe(run().meta.determinismHash);
  });
});

describe("compareQuotes — line items", () => {
  it("classifies every line", () => {
    const result = run();
    expect(line(result, "TL-450")?.status).toBe("increased");
    expect(line(result, "SC-220")?.status).toBe("increased");
    expect(line(result, "CB-115")?.status).toBe("quantity_changed");
    expect(result.lines.find((l) => /freight/i.test(l.description))?.status).toBe("new");
    expect(line(result, "PM-100")?.status).toBe("removed");
  });

  it("computes unit-price change and amount delta", () => {
    const tl = line(run(), "TL-450")!;
    expect(tl.previousUnitPrice).toBe(385);
    expect(tl.currentUnitPrice).toBe(405);
    expect(tl.unitPriceDelta).toBe(20);
    expect(tl.unitPriceChangePct).toBeCloseTo(20 / 385, 10);
    expect(tl.previousAmount).toBe(9240);
    expect(tl.currentAmount).toBe(9720);
    expect(tl.amountDelta).toBe(480);
  });

  it("flags a supplier arithmetic error for one line", () => {
    const cb = line(run(), "CB-115")!;
    expect(cb.currentAmount).toBe(1530);
    expect(cb.arithmetic).toEqual({ stated: 1630, computed: 1530, diff: 100 });
  });

  it("marks a removed line with the amount that disappeared", () => {
    const pm = line(run(), "PM-100")!;
    expect(pm.currentAmount).toBeNull();
    expect(pm.amountDelta).toBe(-1152);
  });
});

describe("compareQuotes — flags", () => {
  it("raises high-severity flags for price, terms and data problems", () => {
    const result = run();
    const codes = result.flags.filter((f) => f.severity === "HIGH").map((f) => f.code);
    expect(codes).toContain("UNIT_PRICE_INCREASE");
    expect(codes).toContain("LIKE_FOR_LIKE_INCREASE");
    expect(codes).toContain("LINE_ARITHMETIC_MISMATCH");
    expect(codes).toContain("ADVANCE_PAYMENT_REQUIRED");
    expect(codes).toContain("LATE_PENALTY_WEAKENED");
    expect(codes).toContain("PENALTY_CAP_REDUCED");
    expect(codes).toContain("WARRANTY_SHORTENED");
    expect(codes).toContain("FREIGHT_NOT_INCLUDED");
  });

  it("keeps the counts in summary consistent with the flag list", () => {
    const result = run();
    const count = (s: string) => result.flags.filter((f) => f.severity === s).length;
    expect(result.summary.high).toBe(count("HIGH"));
    expect(result.summary.medium).toBe(count("MEDIUM"));
    expect(result.summary.low).toBe(count("LOW"));
    expect(result.summary.info).toBe(count("INFO"));
    expect(result.summary.total).toBe(result.flags.length);
    expect(result.summary.high).toBe(9);
    expect(result.summary.medium).toBe(4);
    expect(result.summary.low).toBe(2);
    expect(result.summary.info).toBe(1);
  });

  it("explains the misleading headline with the two components", () => {
    const [flagItem] = flag(run(), "HEADLINE_TOTAL_MISLEADING");
    expect(flagItem).toBeDefined();
    expect(flagItem.severity).toBe("MEDIUM");
    expect(flagItem.detail).toContain("USD 1,182.00");
    expect(flagItem.detail).toContain("USD 900.00");
  });

  it("attaches the previous and current value as evidence to every flag", () => {
    for (const f of run().flags) {
      expect(f.evidence.ref.length).toBeGreaterThan(0);
      expect(f.evidence.source).toMatch(/^(line|term|total|quote)$/);
    }
  });

  it("uses the buyer thresholds from the request", () => {
    const loose = run({ policy: { ...DEFAULT_POLICY, maxUnitPriceIncreasePct: 10 } });
    const unitFlags = flag(loose, "UNIT_PRICE_INCREASE");
    expect(unitFlags.every((f) => f.severity === "LOW")).toBe(true);
    // The like-for-like threshold is independent, so that flag stays HIGH.
    expect(flag(loose, "LIKE_FOR_LIKE_INCREASE")[0].severity).toBe("HIGH");
  });
});

describe("compareQuotes — negotiation and PO summary", () => {
  it("orders negotiation points by severity and de-duplicates them", () => {
    const points = run().negotiationPoints;
    expect(points.length).toBeGreaterThan(4);
    const asks = points.map((p) => p.ask);
    expect(new Set(asks).size).toBe(asks.length);
    expect(asks[0]).toContain("advance payment");
  });

  it("recommends holding the PO while high-severity items are open", () => {
    const { poSummary } = run();
    expect(poSummary.recommendedAction).toBe("hold");
    expect(poSummary.actionReason).toContain("high-severity");
    expect(poSummary.currentSubtotal).toBe(19590);
    expect(poSummary.priceEffect).toBe(900);
    expect(poSummary.keyTerms.find((t) => t.label === "Warranty")?.value).toBe("12 months");
  });

  it("proceeds when nothing exceeds the thresholds", () => {
    const same: QuoteDocument = { ...SAMPLE_PREVIOUS, quoteId: "Q-2026-014-R" };
    const result = compareQuotes({
      previous: SAMPLE_PREVIOUS,
      current: same,
      policy: DEFAULT_POLICY,
      buyer: SAMPLE_BUYER,
    });
    expect(result.summary.total).toBe(0);
    expect(result.poSummary.recommendedAction).toBe("proceed");
  });
});

describe("compareQuotes — email draft", () => {
  it("cites calculated values and states that nothing was sent", () => {
    const { emailDraft } = run();
    expect(emailDraft.subject).toContain("Q-2026-041");
    expect(emailDraft.body).toContain("USD 19,590.00");
    expect(emailDraft.body).toContain("USD 900.00");
    expect(emailDraft.body).toContain("No message has been sent");
    expect(emailDraft.replyBy).toBe("2026-12-25");
    expect(emailDraft.citedFlags.length).toBeLessThanOrEqual(8);
    expect(emailDraft.citedFlags).not.toContain("HEADLINE_TOTAL_MISLEADING");
  });

  it("does not invent numbers that are absent from the comparison", () => {
    const result = run();
    const { emailDraft, ...withoutEmail } = result;
    const source = JSON.stringify(withoutEmail);
    const allowed = new Set([...source.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0])));
    const amounts = [...emailDraft.body.matchAll(/USD ([\d,]+\.\d{2})/g)].map((m) => Number(m[1].replace(/,/g, "")));
    expect(amounts.length).toBeGreaterThan(3);
    for (const amount of amounts) {
      expect(allowed.has(amount)).toBe(true);
    }
  });
});
