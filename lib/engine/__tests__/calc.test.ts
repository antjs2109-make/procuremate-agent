import { describe, expect, it } from "vitest";

import {
  computeCalc,
  dailyCost,
  exposureTotal,
  formatKRW,
  formatManwon,
  formatPct,
  monthsBetween,
  pctChange,
  penaltyExposure,
  stableHash,
  total,
} from "../calc";
import { DEMO_FACTS, DEMO_POLICY, DEMO_PREVIOUS, DEMO_NEXT } from "../preset";

describe("calc — 기본 산식", () => {
  it("월 단가 증감률: 100,000 → 130,000 = +30.0%", () => {
    const rate = pctChange(100000, 130000);
    expect(rate).not.toBeNull();
    expect(rate!).toBeCloseTo(0.3, 10);
    expect(formatPct(rate)).toBe("+30.0%");
  });

  it("기존 값이 0이면 비교하지 않는다(null)", () => {
    expect(pctChange(0, 130000)).toBeNull();
  });

  it("3년 총액: 130,000 × 36 = 4,680,000원", () => {
    expect(total(130000, 36)).toBe(4680000);
  });

  it("기존 단가 3년 총액과 차이: 3,600,000 / +1,080,000", () => {
    expect(total(100000, 36)).toBe(3600000);
    expect(total(130000, 36) - total(100000, 36)).toBe(1080000);
  });

  it("중도해지 위약금 최대: 4,680,000 × 30% = 1,404,000원", () => {
    const at = penaltyExposure(130000, 36, 0, 0.3);
    expect(at.remaining).toBe(4680000);
    expect(at.penalty).toBe(1404000);
  });

  it("12개월 사용 후 해지: 잔여 3,120,000 / 위약금 936,000", () => {
    const at = penaltyExposure(130000, 36, 12, 0.3);
    expect(at.remaining).toBe(3120000);
    expect(at.penalty).toBe(936000);
  });

  it("경과 개월수가 총 기간을 넘어도 음수가 되지 않는다", () => {
    const at = penaltyExposure(130000, 36, 60, 0.3);
    expect(at.remaining).toBe(0);
    expect(at.penalty).toBe(0);
  });

  it("일할 환산과 개월 계산", () => {
    expect(dailyCost(130000)).toBe(4274);
    expect(monthsBetween("2025-12-01", "2026-12-01")).toBe(12);
    expect(monthsBetween("2026-01-31", "2026-02-01")).toBe(0);
  });

  it("표기 형식", () => {
    expect(formatKRW(4680000)).toBe("4,680,000");
    expect(formatManwon(1080000)).toBe("108만 원");
  });
});

describe("calc — 데모 계약 계산 세트", () => {
  const calc = computeCalc(DEMO_FACTS, DEMO_PREVIOUS, DEMO_POLICY, DEMO_NEXT);
  const value = (key: string) => calc.find((c) => c.key === key)?.value;

  it("핵심 키가 모두 계산된다", () => {
    for (const key of ["price_pct", "total_new", "total_prev_same_term", "total_delta", "penalty_max", "penalty_12m", "liability_gap"]) {
      expect(value(key), key).toBeTypeOf("number");
    }
  });

  it("값이 설계서와 일치한다", () => {
    expect(value("price_pct")).toBeCloseTo(30, 6);
    expect(value("total_new")).toBe(4680000);
    expect(value("total_prev_same_term")).toBe(3600000);
    expect(value("total_delta")).toBe(1080000);
    expect(value("penalty_max")).toBe(1404000);
    expect(value("penalty_12m")).toBe(936000);
    expect(value("liability_gap")).toBe(260000);
  });

  it("모든 계산 항목은 산식과 표시값을 함께 가진다", () => {
    for (const c of calc) {
      expect(c.formula.length).toBeGreaterThan(3);
      expect(c.displayValue.length).toBeGreaterThan(1);
    }
  });

  it("정량 노출 합계 = 1,080,000 + 1,404,000 + 260,000", () => {
    expect(exposureTotal(calc)).toBe(2744000);
  });
});

describe("calc — 결정론", () => {
  it("같은 입력이면 항상 같은 해시", () => {
    const a = stableHash(JSON.stringify(DEMO_FACTS));
    const b = stableHash(JSON.stringify(DEMO_FACTS));
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{12}$/);
  });

  it("입력이 바뀌면 해시가 바뀐다", () => {
    const a = stableHash(JSON.stringify(DEMO_FACTS));
    const b = stableHash(JSON.stringify({ ...DEMO_FACTS, monthlyAmount: 131000 }));
    expect(a).not.toBe(b);
  });
});
