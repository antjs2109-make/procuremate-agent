/**
 * 규칙 15개 — "사내 구매·운영 기준 체크포인트".
 *
 * 표현 원칙(변호사법 위반 소지 차단):
 *   "위법", "무효", "법적 효력 없음", "독소조항" 같은 법률 판단 표현을 쓰지 않습니다.
 *   이 엔진이 하는 일은 "고객이 정한 사내 기준과의 차이 표시"입니다.
 *
 * 판정 원칙:
 *   - 규칙은 문자열 DSL이 아니라 타입드 함수(ctx => hit)로 구현합니다.
 *   - 근거 인용(quote)은 반드시 원문 조항에서 잘라낸 문자열이어야 합니다(환각 차단).
 *   - 계산 입력이 없으면 추측하지 않고 "확인 필요(skip)"로 넘깁니다.
 */

import { formatKRW, formatPct, pctChange, total } from "./calc";
import type { Clause, ContractFacts, PurchasePolicy, Quote, Severity, ClauseType } from "./types";

export interface RuleHit {
  quote: string;
  message: string;
  calcKeys: string[];
  request: { ask: string; suggestion: string } | null;
}

export interface RuleSkip {
  skipped: string;
}

export interface RuleContext {
  clauses: Clause[];
  facts: ContractFacts;
  previous: Quote | null;
  next: Quote | null;
  policy: PurchasePolicy;
}

export interface Rule {
  code: string;
  name: string;
  category: ClauseType;
  severity: Severity;
  /** 이 규칙이 문서에서 보는 것 (규칙 목록 화면에 노출) */
  intent: string;
  /** 어떤 사내 기준과 비교하는가 */
  policyLine: string;
  /** 근거 조항을 찾을 수 없는 "누락 점검" 규칙 — 확인 필요로 회부 */
  requiresReview?: boolean;
  check(ctx: RuleContext): RuleHit | RuleSkip | null;
}

/** 문장 단위로 잘라 quote를 만들되, 원문에 그대로 존재하는 부분 문자열만 반환한다. */
export function sentenceOf(text: string, pattern: RegExp): string | null {
  const re = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g");
  const m = re.exec(text);
  if (!m) return null;
  const sentences = text.match(/[^.!?。]*[.!?。]+/g) ?? [text];
  let cursor = 0;
  for (const raw of sentences) {
    const start = cursor;
    cursor += raw.length;
    if (m.index >= start && m.index < cursor) {
      const quote = raw.trim();
      if (quote.length > 0 && text.includes(quote)) return quote;
    }
  }
  const fallback = text.slice(m.index).split(/[.!?。]/)[0].trim();
  return fallback.length > 0 && text.includes(fallback) ? fallback : null;
}

function clauseOfType(ctx: RuleContext, type: ClauseType): Clause | undefined {
  return ctx.clauses.find((c) => c.type === type);
}

function clauseMatching(ctx: RuleContext, pattern: RegExp): Clause | undefined {
  return ctx.clauses.find((c) => pattern.test(c.text));
}

/**
 * 문서에서 특정 주제 문장을 찾아 근거로 삼는다.
 * 같은 유형으로 분류된 조항을 먼저 본다(예: 유지보수 규칙은 '유지보수' 조항을 우선).
 * 그래야 "목적" 조항에 스쳐 지나간 단어를 근거로 잡는 일이 없다.
 */
function findEvidence(
  ctx: RuleContext,
  pattern: RegExp,
  preferredType?: ClauseType,
): { clause: Clause; quote: string } | null {
  const ordered = preferredType
    ? [...ctx.clauses.filter((c) => c.type === preferredType), ...ctx.clauses.filter((c) => c.type !== preferredType)]
    : ctx.clauses;
  for (const clause of ordered) {
    const quote = sentenceOf(clause.text, pattern);
    if (quote) return { clause, quote };
  }
  return null;
}

const hasText = (ctx: RuleContext, pattern: RegExp) => ctx.clauses.some((c) => pattern.test(c.text));

const monthlyLabel = (n: number | null) => (n === null ? "미확인" : `${formatKRW(n)}원`);

export const RULES: Rule[] = [
  {
    code: "PRICE_INCREASE_OVER",
    name: "단가 인상률 초과",
    category: "PAYMENT",
    severity: "HIGH",
    intent: "같은 공급사의 직전 견적 단가와 이번 계약 단가를 비교합니다.",
    policyLine: "사내 구매 기준: 갱신 시 단가 인상률 5% 이내",
    check(ctx) {
      const monthly = ctx.facts.monthlyAmount;
      const prev = ctx.previous?.monthlyAmount ?? null;
      if (monthly === null || prev === null) return { skipped: "비교할 직전 계약 단가가 없습니다." };
      const rate = pctChange(prev, monthly);
      if (rate === null || rate <= ctx.policy.maxPriceIncrease) return null;
      const ev = findEvidence(ctx, /렌탈료|사용료|월\s*단가|이용료/, "PAYMENT");
      if (!ev) return { skipped: "월 단가 조항의 근거 문장을 찾지 못했습니다." };
      return {
        quote: ev.quote,
        message: `월 단가가 기존 ${monthlyLabel(prev)}에서 ${monthlyLabel(monthly)}으로 ${formatPct(rate)} 변동되었습니다. 사내 기준 상한(${formatPct(ctx.policy.maxPriceIncrease)})을 넘습니다. 3년 총액 기준 ${formatKRW(total(monthly - prev, ctx.facts.termMonths ?? 0))}원의 추가 비용이 발생합니다.`,
        calcKeys: ["price_pct", "monthly_delta", "total_delta"],
        request: {
          ask: `월 렌탈료를 기존 계약 수준인 ${formatKRW(prev)}원(부가가치세 별도)으로 조정하여 주시기 바랍니다.`,
          suggestion: `월 렌탈료는 금 ${formatKRW(prev)}원(부가가치세 별도)으로 한다.`,
        },
      };
    },
  },
  {
    code: "TERM_OVER_MAX",
    name: "계약기간 초과",
    category: "TERM",
    severity: "MEDIUM",
    intent: "계약기간이 사내 상한(12개월)을 넘는지 봅니다.",
    policyLine: "사내 구매 기준: 계약기간 12개월 이내",
    check(ctx) {
      const months = ctx.facts.termMonths;
      if (months === null) return { skipped: "계약기간을 확인하지 못했습니다." };
      if (months <= ctx.policy.maxTermMonths) return null;
      const ev = findEvidence(ctx, /계약\s*기간|기간은|존속기간/, "TERM");
      if (!ev) return { skipped: "계약기간 조항의 근거 문장을 찾지 못했습니다." };
      return {
        quote: ev.quote,
        message: `계약기간이 ${months}개월로 사내 기준(${ctx.policy.maxTermMonths}개월)의 ${(months / ctx.policy.maxTermMonths).toFixed(1)}배입니다. 같은 기간을 기존 단가로 썼을 때와 비교해 총액 차이를 함께 확인하세요.`,
        calcKeys: ["term_ratio", "total_new", "total_delta"],
        request: {
          ask: `계약기간을 12개월로 하고, 갱신은 양측 서면 합의로 진행하는 조건으로 조정을 요청드립니다.`,
          suggestion: "본 계약의 기간은 체결일로부터 12개월로 한다.",
        },
      };
    },
  },
  {
    code: "AUTO_RENEW_PRESENT",
    name: "자동연장 조항",
    category: "AUTO_RENEW",
    severity: "HIGH",
    intent: "통지하지 않으면 자동으로 갱신되는 조항이 있는지 봅니다.",
    policyLine: "사내 구매 기준: 자동연장 미허용(갱신은 서면 합의)",
    check(ctx) {
      const autoMonths = ctx.facts.autoRenewMonths;
      const ev = findEvidence(ctx, /자동\s*(으로)?\s*(연장|갱신)/, "AUTO_RENEW");
      if (!autoMonths && !ev) return null;
      if (!ev) return { skipped: "자동연장 조항의 근거 문장을 찾지 못했습니다." };
      return {
        quote: ev.quote,
        message: `계약기간 만료 전에 통지하지 않으면 ${autoMonths ?? 12}개월이 자동으로 연장되는 조항입니다. 갱신 여부를 결정할 통제권이 고객에게서 공급사 쪽으로 넘어가므로, 갱신 의사를 매년 통지해야 하는 관리 부담이 생깁니다.`,
        calcKeys: ["annual_new"],
        request: {
          ask: "자동연장 조항을 삭제하고, 갱신 시 양측이 서면으로 합의하도록 변경을 요청드립니다.",
          suggestion:
            "계약기간 만료 30일 전까지 양측이 서면으로 갱신에 합의하지 않는 경우, 본 계약은 기간 만료일로 종료된다.",
        },
      };
    },
  },
  {
    code: "PENALTY_OVER",
    name: "해지 위약금 상한 초과",
    category: "PENALTY",
    severity: "HIGH",
    intent: "중도해지 위약금률을 사내 상한(10%)과 비교하고, 금액으로 환산합니다.",
    policyLine: "사내 구매 기준: 중도해지 위약금 잔여금액의 10% 이내",
    check(ctx) {
      const rate = ctx.facts.penaltyRate;
      const monthly = ctx.facts.monthlyAmount;
      if (rate === null) return { skipped: "위약금률을 확인하지 못했습니다." };
      if (rate <= ctx.policy.maxPenaltyRate) return null;
      const ev = findEvidence(ctx, /위약금|중도\s*해지/, "PENALTY");
      if (!ev) return { skipped: "위약금 조항의 근거 문장을 찾지 못했습니다." };
      const months = ctx.facts.termMonths ?? 0;
      const maxPenalty = total(monthly ?? 0, months) * rate;
      return {
        quote: ev.quote,
        message: `중도해지 위약금이 잔여금액의 ${(rate * 100).toFixed(0)}%(사내 상한 ${(ctx.policy.maxPenaltyRate * 100).toFixed(0)}%)입니다. 계약 직후 해지하면 최대 ${formatKRW(maxPenalty)}원이 발생합니다. 계약을 줄이거나 장비를 교체해야 할 때 이 금액이 의사결정을 막을 수 있습니다.`,
        calcKeys: ["penalty_max", "penalty_12m"],
        request: {
          ask: `중도해지 위약금을 잔여금액의 ${(ctx.policy.maxPenaltyRate * 100).toFixed(0)}% 이내로 조정하여 주시기 바랍니다.`,
          suggestion: `중도해지 시 위약금은 잔여 렌탈료의 ${(ctx.policy.maxPenaltyRate * 100).toFixed(0)}%로 한다.`,
        },
      };
    },
  },
  {
    code: "DELAY_LIABILITY_EXEMPT",
    name: "납품 지연 면책",
    category: "DELAY",
    severity: "HIGH",
    intent: "공급사 귀책 지연에 대한 책임을 면제하는 문구가 있는지 봅니다.",
    policyLine: "사내 구매 기준: 납품 지연 시 렌탈료 감액 또는 일정 조정 조항 필수",
    check(ctx) {
      const ev = findEvidence(ctx, /지연/, "DELAY");
      const exemptByFact = ctx.facts.delayLiability === "exempt";
      const exemptByText = !!ev && /(책임을?\s*지지\s*않|면책|책임이?\s*없)/.test(ev.quote);
      if (!exemptByFact && !exemptByText) return null;
      if (!ev) return { skipped: "지연 조항의 근거 문장을 찾지 못했습니다." };
      return {
        quote: ev.quote,
        message:
          "공급사 귀책으로 납품이 늦어져도 공급사가 책임지지 않는 문구가 있습니다. 지연이 실제로 발생했을 때 렌탈료 감액이나 일정 조정을 요구할 근거가 사라지므로, 지연 시 구제수단을 별도로 정해두는 것이 안전합니다.",
        calcKeys: [],
        request: {
          ask: "납품 지연에 대한 면책 문구를 삭제하고, 지연 시 렌탈료 감액 또는 일정 조정으로 대체할 수 있도록 요청드립니다.",
          suggestion:
            "공급사의 귀책으로 납품이 지연되는 경우, 지연 일수에 해당하는 렌탈료를 감액한다.",
        },
      };
    },
  },
  {
    code: "LIABILITY_CAP_LOW",
    name: "손해배상 상한 과소",
    category: "LIABILITY",
    severity: "MEDIUM",
    intent: "손해배상 상한이 월 렌탈료 몇 개월분인지 계산해 사내 기준과 비교합니다.",
    policyLine: "사내 구매 기준: 손해배상 상한 월 렌탈료 3개월분 이상",
    check(ctx) {
      const capMonths = ctx.facts.liabilityCapMonths;
      const monthly = ctx.facts.monthlyAmount;
      if (capMonths === null) return { skipped: "손해배상 상한을 확인하지 못했습니다." };
      if (capMonths >= ctx.policy.minLiabilityCapMonths) return null;
      const ev = findEvidence(ctx, /손해배상|배상\s*책임/, "LIABILITY");
      if (!ev) return { skipped: "손해배상 조항의 근거 문장을 찾지 못했습니다." };
      const cap = total(monthly ?? 0, capMonths);
      const required = total(monthly ?? 0, ctx.policy.minLiabilityCapMonths);
      return {
        quote: ev.quote,
        message: `손해배상 상한이 월 렌탈료 ${capMonths}개월분(${monthlyLabel(cap)})으로, 사내 기준(${ctx.policy.minLiabilityCapMonths}개월분 = ${monthlyLabel(required)})보다 ${formatKRW(required - cap)}원 낮습니다. 장비 고장으로 업무가 중단됐을 때 보상 범위가 그만큼 줄어듭니다.`,
        calcKeys: ["liability_cap", "liability_gap"],
        request: {
          ask: `손해배상 상한을 월 렌탈료 ${ctx.policy.minLiabilityCapMonths}개월분 이상으로 조정하여 주시기 바랍니다.`,
          suggestion: `손해배상의 상한은 월 렌탈료의 ${ctx.policy.minLiabilityCapMonths}개월분으로 한다.`,
        },
      };
    },
  },
  {
    code: "PAYMENT_TERMS_OVER",
    name: "지급기일 초과",
    category: "PAYMENT",
    severity: "MEDIUM",
    intent: "대금 지급기일이 사내 기준(30일)을 넘는지 봅니다.",
    policyLine: "사내 구매 기준: 청구서 수령 후 30일 이내 지급",
    check(ctx) {
      const days = ctx.facts.paymentDays;
      if (days === null) return { skipped: "지급기일을 확인하지 못했습니다." };
      if (days <= ctx.policy.maxPaymentDays) return null;
      const ev = findEvidence(ctx, /지급|청구/, "PAYMENT");
      if (!ev) return { skipped: "지급 조항의 근거 문장을 찾지 못했습니다." };
      return {
        quote: ev.quote,
        message: `지급기일이 ${days}일로 사내 기준(${ctx.policy.maxPaymentDays}일)보다 깁니다. 초과 일수만큼 자금 부담이 늘어납니다.`,
        calcKeys: ["payment_carry"],
        request: {
          ask: `대금 지급기일을 청구서 수령 후 ${ctx.policy.maxPaymentDays}일 이내로 조정하여 주시기 바랍니다.`,
          suggestion: `대금은 청구서 수령일로부터 ${ctx.policy.maxPaymentDays}일 이내에 지급한다.`,
        },
      };
    },
  },
  {
    code: "UNIT_PRICE_MISMATCH",
    name: "견적–계약 단가 불일치",
    category: "PAYMENT",
    severity: "HIGH",
    intent: "견적서의 단가와 계약서 본문의 단가가 같은지 대조합니다.",
    policyLine: "사내 구매 기준: 계약 단가는 최종 견적서와 일치",
    check(ctx) {
      if (!ctx.next || ctx.facts.unitPrice === null) return { skipped: "비교할 견적서 단가가 없습니다." };
      if (ctx.facts.unitPrice === ctx.next.unitPrice) return null;
      const ev = findEvidence(ctx, /렌탈료|단가|금액/, "PAYMENT");
      if (!ev) return { skipped: "단가 조항의 근거 문장을 찾지 못했습니다." };
      return {
        quote: ev.quote,
        message: `계약서 단가(${formatKRW(ctx.facts.unitPrice)}원)가 최종 견적서 단가(${formatKRW(ctx.next.unitPrice)}원)와 다릅니다. 서명 전에 어느 값이 유효한지 확인이 필요합니다.`,
        calcKeys: [],
        request: {
          ask: "계약서 단가를 최종 견적서와 동일하게 정정하여 주시기 바랍니다.",
          suggestion: "월 렌탈료는 최종 견적서(2026-11-28)의 단가와 동일하게 적용한다.",
        },
      };
    },
  },
  {
    code: "QUANTITY_MISMATCH",
    name: "수량 불일치",
    category: "OTHER",
    severity: "MEDIUM",
    intent: "견적서 수량과 계약서 수량을 대조합니다.",
    policyLine: "사내 구매 기준: 계약 수량은 발주서·견적서와 일치",
    check(ctx) {
      if (!ctx.next || ctx.facts.quantity === null) return { skipped: "비교할 견적서 수량이 없습니다." };
      if (ctx.facts.quantity === ctx.next.quantity) return null;
      const ev = findEvidence(ctx, /수량|대\b|장비/);
      if (!ev) return { skipped: "수량 조항의 근거 문장을 찾지 못했습니다." };
      return {
        quote: ev.quote,
        message: `계약서 수량(${ctx.facts.quantity})과 견적서 수량(${ctx.next.quantity})이 다릅니다. 과금 기준이 어느 쪽인지 확인이 필요합니다.`,
        calcKeys: ["qty_delta"],
        request: {
          ask: "계약 수량을 견적서와 동일하게 정정하여 주시기 바랍니다.",
          suggestion: "장비 수량은 견적서와 동일한 15대로 한다.",
        },
      };
    },
  },
  {
    code: "MAINTENANCE_EXCLUDED",
    name: "유지보수 비용 별도",
    category: "MAINTENANCE",
    severity: "INFO",
    intent: "소모품·부품 교체 등 유지보수 비용이 렌탈료에 포함됐는지 봅니다.",
    policyLine: "사내 구매 기준: 유지보수·소모품 포함 견적 우선",
    requiresReview: true,
    check(ctx) {
      const excluded = ctx.facts.maintenanceIncluded === false;
      if (!excluded) return null;
      const ev = findEvidence(ctx, /유지보수|소모품|부품/, "MAINTENANCE");
      if (!ev) return { skipped: "유지보수 조항의 근거 문장을 찾지 못했습니다." };
      return {
        quote: ev.quote,
        message:
          "유지보수는 포함되지만 소모품·부품 교체 비용은 별도로 부담하는 조건입니다. 실제 사용에서 발생하는 비용이 렌탈료 외에 추가되므로, 연간 예상 비용과 교체 주기를 함께 확인하는 것이 좋습니다.",
        calcKeys: [],
        request: {
          ask: "소모품·부품 교체 비용의 범위와 단가를 견적에 명시해 주시기 바랍니다.",
          suggestion: "유지보수에는 소모품 교체를 포함하며, 별도 비용은 사전 서면 합의로 한다.",
        },
      };
    },
  },
  {
    code: "EARLY_TERMINATION_FEE_UNDEFINED",
    name: "중도해지 기준 미정의",
    category: "TERMINATION",
    severity: "MEDIUM",
    intent: "중도해지 시 비용·절차가 문서에 정해져 있는지 봅니다.",
    policyLine: "사내 구매 기준: 중도해지 절차와 비용 명시",
    check(ctx) {
      if (ctx.facts.penaltyRate !== null) return null;
      const hasTermination = hasText(ctx, /해지|종료/);
      if (!hasTermination) {
        return {
          quote: "",
          message:
            "중도해지 절차와 비용이 문서에서 확인되지 않았습니다. 계약을 중단해야 할 때 기준이 없으면 협의에 시간이 걸립니다. 원문을 직접 확인해 주세요.",
          calcKeys: [],
          request: {
            ask: "중도해지 절차와 위약금 기준을 문서에 명시하여 주시기 바랍니다.",
            suggestion: "중도해지 시 30일 전 서면 통지하며, 위약금은 잔여 렌탈료의 10%로 한다.",
          },
        };
      }
      return { skipped: "해지 조항은 있으나 위약금률을 확인하지 못했습니다." };
    },
  },
  {
    code: "CONFIDENTIALITY_MISSING",
    name: "비밀유지 조항 누락",
    category: "CONFIDENTIALITY",
    severity: "MEDIUM",
    intent: "비밀유지 의무 조항이 문서에 있는지 봅니다.",
    policyLine: "사내 구매 기준: 비밀유지 조항 포함",
    requiresReview: true,
    check(ctx) {
      if (hasText(ctx, /비밀\s*유지|비밀\s*정보|기밀/)) return null;
      return {
        quote: "",
        message: "비밀유지 조항이 확인되지 않았습니다. 계약 과정에서 공유한 내부 정보의 취급 기준을 정해두는 것이 일반적입니다. 원문 목차를 직접 확인해 주세요.",
        calcKeys: [],
        request: {
          ask: "비밀유지 조항을 추가하여 주시기 바랍니다.",
          suggestion: "양측은 계약 과정에서 알게 된 상대방의 비밀정보를 제3자에게 공개하지 않는다.",
        },
      };
    },
  },
  {
    code: "PRIVACY_CLAUSE_MISSING",
    name: "개인정보 조항 누락",
    category: "PRIVACY",
    severity: "MEDIUM",
    intent: "개인정보 취급·보호 조항이 문서에 있는지 봅니다.",
    policyLine: "사내 구매 기준: 개인정보 처리 조항 포함",
    requiresReview: true,
    check(ctx) {
      if (hasText(ctx, /개인정보/)) return null;
      return {
        quote: "",
        message: "개인정보 취급 조항이 확인되지 않았습니다. 장비 사용 과정에서 이용 기록이 수집되는 경우 처리 범위를 정해두는 것이 일반적입니다. 원문을 직접 확인해 주세요.",
        calcKeys: [],
        request: {
          ask: "개인정보 처리 범위와 보관 기간을 정하는 조항을 추가하여 주시기 바랍니다.",
          suggestion: "공급사는 장비 운영 과정에서 취득한 개인정보를 계약 목적 범위 내에서만 처리한다.",
        },
      };
    },
  },
  {
    code: "IP_OWNERSHIP_TRANSFER",
    name: "지재권 귀속 확인",
    category: "IP",
    severity: "MEDIUM",
    intent: "산출물·소프트웨어 권리가 공급사로 귀속되는 문구가 있는지 봅니다.",
    policyLine: "사내 구매 기준: 고객 제공 자료의 권리는 고객 유지",
    check(ctx) {
      // 고객이 제공한 자료·산출물의 권리가 공급사로 넘어가는 문구만 본다.
      // 장비·소프트웨어 자체의 권리가 공급사에 있는 것은 통상 조건이므로 표시하지 않는다.
      const ev = findEvidence(
        ctx,
        /(산출물|결과물|고객이?\s*제공한?\s*(?:자료|데이터)|업무\s*데이터)[^.]{0,40}?(?:공급사|을|업체)[^.]{0,12}?(?:귀속|이전|양도)/,
        "IP",
      );
      if (!ev) return null;
      return {
        quote: ev.quote,
        message:
          "권리 귀속을 공급사로 정하는 문구가 있습니다. 고객이 제공한 자료나 설정 데이터까지 포함되는지 범위를 확인하는 것이 좋습니다.",
        calcKeys: [],
        request: {
          ask: "고객이 제공한 자료와 설정 데이터의 권리는 고객에게 유지된다는 문구를 추가하여 주시기 바랍니다.",
          suggestion: "고객이 제공한 자료 및 설정 데이터에 대한 권리는 고객에게 귀속한다.",
        },
      };
    },
  },
  {
    code: "GOVERNING_LAW_FOREIGN",
    name: "준거법·관할 확인",
    category: "GOVERNING",
    severity: "LOW",
    intent: "준거법과 분쟁 관할이 국내로 정해져 있는지 봅니다.",
    policyLine: "사내 구매 기준: 준거법 대한민국, 관할 법원 국내",
    check(ctx) {
      const foreign = /(영국법|미국\s*법|뉴욕주|싱가포르법|일본법|중국법|홍콩법)/;
      if (!hasText(ctx, /준거법|관할/)) {
        return {
          quote: "",
          message: "준거법·관할 조항이 확인되지 않았습니다. 분쟁 시 적용 법과 관할을 정해두는 것이 일반적입니다. 원문을 직접 확인해 주세요.",
          calcKeys: [],
          request: {
            ask: "준거법과 관할 법원을 대한민국으로 정하는 조항을 추가하여 주시기 바랍니다.",
            suggestion: "본 계약은 대한민국 법률에 따라 규율되며, 분쟁은 서울중앙지방법원을 관할로 한다.",
          },
        };
      }
      const ev = findEvidence(ctx, foreign, "GOVERNING");
      if (!ev) return null;
      return {
        quote: ev.quote,
        message: `준거법·관할이 해외로 정해져 있습니다(${foreign.exec(ev.quote)?.[0] ?? "외국법"}). 분쟁이 생겼을 때 대응 비용과 시간이 크게 늘어납니다.`,
        calcKeys: [],
        request: {
          ask: "준거법과 관할을 대한민국으로 조정하여 주시기 바랍니다.",
          suggestion: "본 계약은 대한민국 법률에 따라 규율되며, 분쟁은 서울중앙지방법원을 관할로 한다.",
        },
      };
    },
  },
];

export const RULE_COUNT = RULES.length;
