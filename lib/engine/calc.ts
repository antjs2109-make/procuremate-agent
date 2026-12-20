/**
 * 숫자 계산 — LLM 금지 구역.
 *
 * 이 파일의 모든 값은 입력값에서 결정론적으로 계산됩니다.
 * 같은 계약서를 100번 넣어도 같은 숫자가 나옵니다.
 * 결과 옆에는 항상 산식(formula)을 함께 반환해 화면에 노출합니다.
 */

import type { CalcResult, ContractFacts, PurchasePolicy, Quote } from "./types";

export const roundWon = (n: number): number => Math.round(n);

/** (신규 − 기존) / 기존. 기존이 0이면 비교 불가(null). */
export function pctChange(prev: number, next: number): number | null {
  if (!Number.isFinite(prev) || !Number.isFinite(next)) return null;
  if (prev === 0) return null;
  return (next - prev) / prev;
}

/** 총액 = 월액 × 개월수 (원 단위 반올림). */
export function total(monthly: number, months: number): number {
  return roundWon(monthly * months);
}

/**
 * 중도해지 노출액.
 * 잔여금액 = 월액 × (총 개월수 − 경과 개월수), 위약금 = 잔여금액 × 위약금률.
 */
export function penaltyExposure(
  monthly: number,
  totalMonths: number,
  elapsedMonths: number,
  rate: number,
): { remainingMonths: number; remaining: number; penalty: number } {
  const remainingMonths = Math.max(totalMonths - elapsedMonths, 0);
  const remaining = roundWon(monthly * remainingMonths);
  return { remainingMonths, remaining, penalty: roundWon(remaining * rate) };
}

/** 월액을 일 단위로 환산 (연 365일). 지급기일 초과의 자금 부담을 계산할 때 씀. */
export function dailyCost(monthly: number): number {
  return roundWon((monthly * 12) / 365);
}

/** 두 날짜(YYYY-MM-DD) 사이의 개월 수. 일 단위는 버림. */
export function monthsBetween(startISO: string, endISO: string): number {
  const start = new Date(startISO + "T00:00:00Z");
  const end = new Date(endISO + "T00:00:00Z");
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  let months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth());
  if (end.getUTCDate() < start.getUTCDate()) months -= 1;
  return Math.max(months, 0);
}

export function formatKRW(n: number): string {
  return Math.round(n).toLocaleString("ko-KR");
}

export function formatPct(rate: number | null, digits = 1): string {
  if (rate === null) return "비교 불가";
  const sign = rate > 0 ? "+" : "";
  return `${sign}${(rate * 100).toFixed(digits)}%`;
}

/** 1,080,000 → "108만 원" (만 원 미만은 버림, 화면 요약용) */
export function formatManwon(n: number): string {
  const man = Math.round(n / 10_000);
  return `${man.toLocaleString("ko-KR")}만 원`;
}

const krw = (
  key: string,
  label: string,
  formula: string,
  inputs: Record<string, number>,
  value: number,
  note?: string,
): CalcResult => ({
  key,
  label,
  formula,
  inputs,
  value,
  unit: "KRW",
  displayValue: `${formatKRW(value)}원`,
  note,
});

/**
 * 계약 1건의 전체 계산 세트.
 * 계산할 수 없는 항목은 아예 만들지 않습니다(추측 금지).
 */
export function computeCalc(
  facts: ContractFacts,
  previous: Quote | null,
  policy: PurchasePolicy,
  next: Quote | null = null,
): CalcResult[] {
  const out: CalcResult[] = [];
  const monthly = facts.monthlyAmount;
  const months = facts.termMonths;
  const prevMonthly = previous?.monthlyAmount ?? null;

  if (monthly !== null && prevMonthly !== null && prevMonthly > 0) {
    const rate = pctChange(prevMonthly, monthly);
    if (rate !== null) {
      out.push({
        key: "price_pct",
        label: "월 단가 증감률",
        formula: `(${formatKRW(monthly)} − ${formatKRW(prevMonthly)}) ÷ ${formatKRW(prevMonthly)}`,
        inputs: { prevMonthly, monthly },
        value: Number((rate * 100).toFixed(4)),
        unit: "PERCENT",
        displayValue: formatPct(rate),
        note: `사내 상한 ${formatPct(policy.maxPriceIncrease)}`,
      });
      out.push(
        krw(
          "monthly_delta",
          "월 단가 차액",
          `${formatKRW(monthly)} − ${formatKRW(prevMonthly)}`,
          { monthly, prevMonthly },
          monthly - prevMonthly,
        ),
      );
    }
  }

  if (monthly !== null && months !== null) {
    out.push(
      krw(
        "total_new",
        "계약 총액",
        `${formatKRW(monthly)} × ${months}개월`,
        { monthly, months },
        total(monthly, months),
      ),
    );
  }

  // 기존 단가로 같은 기간을 썼다면? — "기간이 늘어난 만큼"을 분리해 보여주기 위한 기준선.
  if (prevMonthly !== null && months !== null) {
    const prevTotalSameTerm = total(prevMonthly, months);
    out.push(
      krw(
        "total_prev_same_term",
        "기존 단가 기준 총액",
        `${formatKRW(prevMonthly)} × ${months}개월`,
        { prevMonthly, months },
        prevTotalSameTerm,
        "기간을 동일하게 맞춘 비교값",
      ),
    );
    if (monthly !== null) {
      out.push(
        krw(
          "total_delta",
          "총액 증가분",
          `${formatKRW(total(monthly, months))} − ${formatKRW(prevTotalSameTerm)}`,
          { newTotal: total(monthly, months), prevTotalSameTerm },
          total(monthly, months) - prevTotalSameTerm,
        ),
      );
    }
  }

  if (monthly !== null) {
    out.push(
      krw("annual_new", "연간 비용", `${formatKRW(monthly)} × 12개월`, { monthly }, total(monthly, 12)),
    );
    if (prevMonthly !== null) {
      out.push(
        krw(
          "annual_delta",
          "연간 증가분",
          `${formatKRW(total(monthly, 12))} − ${formatKRW(total(prevMonthly, 12))}`,
          { newAnnual: total(monthly, 12), prevAnnual: total(prevMonthly, 12) },
          total(monthly, 12) - total(prevMonthly, 12),
        ),
      );
    }
  }

  const penaltyRate = facts.penaltyRate;
  if (monthly !== null && months !== null && penaltyRate !== null) {
    const atStart = penaltyExposure(monthly, months, 0, penaltyRate);
    out.push(
      krw(
        "penalty_max",
        "중도해지 위약금(최대)",
        `${formatKRW(atStart.remaining)} × ${(penaltyRate * 100).toFixed(0)}%`,
        { remaining: atStart.remaining, rate: penaltyRate },
        atStart.penalty,
        `잔여금액 = ${formatKRW(monthly)} × ${months}개월`,
      ),
    );
    const atYear = penaltyExposure(monthly, months, Math.min(12, months), penaltyRate);
    out.push(
      krw(
        "penalty_12m",
        "1년 사용 후 해지 시 위약금",
        `${formatKRW(atYear.remaining)} × ${(penaltyRate * 100).toFixed(0)}%`,
        { remaining: atYear.remaining, rate: penaltyRate },
        atYear.penalty,
      ),
    );
  }

  if (facts.termMonths !== null && previous?.termMonths) {
    const ratio = facts.termMonths / previous.termMonths;
    out.push({
      key: "term_ratio",
      label: "계약기간 배수",
      formula: `${facts.termMonths}개월 ÷ ${previous.termMonths}개월`,
      inputs: { newMonths: facts.termMonths, prevMonths: previous.termMonths },
      value: Number(ratio.toFixed(2)),
      unit: "COUNT",
      displayValue: `${ratio.toFixed(1)}배`,
      note: `사내 상한 ${policy.maxTermMonths}개월`,
    });
  }

  if (monthly !== null && facts.liabilityCapMonths !== null) {
    const cap = total(monthly, facts.liabilityCapMonths);
    const required = total(monthly, policy.minLiabilityCapMonths);
    out.push(
      krw(
        "liability_cap",
        "손해배상 상한",
        `${formatKRW(monthly)} × ${facts.liabilityCapMonths}개월`,
        { monthly, capMonths: facts.liabilityCapMonths },
        cap,
        `사내 기준 ${policy.minLiabilityCapMonths}개월분 = ${formatKRW(required)}원`,
      ),
    );
    if (cap < required) {
      out.push(
        krw(
          "liability_gap",
          "손해배상 상한 부족분",
          `${formatKRW(required)} − ${formatKRW(cap)}`,
          { required, cap },
          required - cap,
        ),
      );
    }
  }

  if (facts.paymentDays !== null && facts.paymentDays > policy.maxPaymentDays && monthly !== null) {
    const extraDays = facts.paymentDays - policy.maxPaymentDays;
    out.push(
      krw(
        "payment_carry",
        "지급기일 초과에 따른 자금 부담(1회분)",
        `${formatKRW(dailyCost(monthly))} × ${extraDays}일`,
        { daily: dailyCost(monthly), extraDays },
        dailyCost(monthly) * extraDays,
        "월 렌탈료를 일할 환산한 참고값",
      ),
    );
  }

  if (next && previous && next.quantity !== previous.quantity) {
    out.push({
      key: "qty_delta",
      label: "수량 차이",
      formula: `${next.quantity}대 − ${previous.quantity}대`,
      inputs: { nextQty: next.quantity, prevQty: previous.quantity },
      value: next.quantity - previous.quantity,
      unit: "COUNT",
      displayValue: `${next.quantity - previous.quantity}대`,
    });
  }

  return out;
}

/** 정량 노출 합계 — 서로 배타적이지 않은 항목의 단순 합산임을 화면에 명시한다. */
export function exposureTotal(calc: CalcResult[]): number {
  const keys = ["total_delta", "penalty_max", "liability_gap"];
  return calc
    .filter((c) => keys.includes(c.key))
    .reduce((sum, c) => sum + c.value, 0)
    .valueOf();
}

/**
 * 결정론 해시 — 같은 입력이면 항상 같은 값. "3회 실행 동일 결과"를 화면에서 증명하는 데 씀.
 * (node:crypto를 쓰지 않아 브라우저/엣지 어디서든 동작하는 FNV-1a)
 */
export function stableHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  let h2 = 0x1000193;
  for (let i = input.length - 1; i >= 0; i--) {
    h2 ^= input.charCodeAt(i);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return (h.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).slice(0, 12);
}
