/**
 * 규칙 평가기 — Rule[] → Finding[].
 *
 * 환각 차단 4단계:
 *  1) 근거 인용(quote)이 원문 조항에 그대로 존재해야 Finding을 만든다.
 *  2) 계산값은 calc.ts 결과만 인용한다(LLM 숫자 금지).
 *  3) 좌표(page/bbox)가 없으면 판정이 아니라 '확인 필요'로 회부한다.
 *  4) 법률 판단 표현은 생성 단계에서 치환한다.
 */

import { computeCalc, exposureTotal, formatKRW, stableHash } from "./calc";
import { RULES, sentenceOf } from "./rules";
import type { AnalysisInput, AnalysisResult, CalcResult, Finding, Severity } from "./types";

const SEVERITY_SCORE: Record<Severity, number> = { HIGH: 25, MEDIUM: 10, LOW: 4, INFO: 2 };
const SEVERITY_ORDER: Record<Severity, number> = { HIGH: 0, MEDIUM: 1, LOW: 2, INFO: 3 };

/** 법률 자문으로 읽힐 수 있는 표현 → 구매·운영 리스크 표현 */
const LANGUAGE_FIXES: [RegExp, string][] = [
  [/위법/g, "사내 기준 초과"],
  [/무효/g, "조정 필요"],
  [/법적\s*효력(이)?\s*없/g, "사내 기준과 차이"],
  [/독소\s*조항/g, "비용·운영 리스크 조항"],
  [/소송/g, "분쟁"],
  [/불법/g, "기준 초과"],
  [/청구하세요/g, "확인을 요청하세요"],
  [/승소/g, "대응"],
];

export const FORBIDDEN_TERMS = ["위법", "무효", "법적 효력", "독소조항", "소송", "불법", "승소"];

export function sanitizeLanguage(text: string): string {
  return LANGUAGE_FIXES.reduce((acc, [re, replacement]) => acc.replace(re, replacement), text);
}

export function assertNoLegalAdvice(...texts: string[]): void {
  for (const text of texts) {
    for (const term of FORBIDDEN_TERMS) {
      if (text.includes(term)) {
        throw new Error(`금지 표현("${term}")이 결과물에 포함되었습니다: ${text.slice(0, 60)}…`);
      }
    }
  }
}

export function evaluate(input: AnalysisInput): AnalysisResult {
  const { clauses, facts, previous, policy, next } = input;
  const calc = computeCalc(facts, previous, policy, next);
  const calcByKey = new Map<string, CalcResult>(calc.map((c) => [c.key, c]));

  const findings: Finding[] = [];
  const skipped: { ruleCode: string; reason: string }[] = [];
  const ruleTable: AnalysisResult["ruleTable"] = [];

  for (const rule of RULES) {
    let outcome: ReturnType<typeof rule.check>;
    try {
      outcome = rule.check({ clauses, facts, previous, next, policy });
    } catch (err) {
      // 규칙 하나가 실패해도 전체 분석을 멈추지 않는다.
      skipped.push({
        ruleCode: rule.code,
        reason: `규칙 평가 중 오류가 발생해 확인 필요로 넘겼습니다(${err instanceof Error ? err.message : "unknown"}).`,
      });
      ruleTable.push({
        code: rule.code,
        name: rule.name,
        severity: rule.severity,
        fired: false,
        reason: "평가 오류 · 확인 필요",
      });
      continue;
    }

    if (!outcome) {
      ruleTable.push({ code: rule.code, name: rule.name, severity: rule.severity, fired: false, reason: "해당 없음" });
      continue;
    }
    if ("skipped" in outcome) {
      skipped.push({ ruleCode: rule.code, reason: outcome.skipped });
      ruleTable.push({ code: rule.code, name: rule.name, severity: rule.severity, fired: false, reason: outcome.skipped });
      continue;
    }

    // 근거 앵커링: quote는 원문 조항에 그대로 있어야 한다.
    const quote = outcome.quote ?? "";
    let clause = quote ? clauses.find((c) => c.text.includes(quote)) : undefined;

    // 근거가 없는데 판정을 만들 수는 없다. (누락 점검 규칙은 '확인 필요'로만 회부)
    if (!clause && quote) {
      skipped.push({
        ruleCode: rule.code,
        reason: "근거 문장이 원문 조항에서 확인되지 않아 표시하지 않았습니다(환각 방지).",
      });
      ruleTable.push({
        code: rule.code,
        name: rule.name,
        severity: rule.severity,
        fired: false,
        reason: "근거 문장 미확인",
      });
      continue;
    }
    if (!clause && !rule.requiresReview && rule.severity !== "LOW") {
      skipped.push({
        ruleCode: rule.code,
        reason: "근거 조항을 특정하지 못해 표시하지 않았습니다.",
      });
      ruleTable.push({
        code: rule.code,
        name: rule.name,
        severity: rule.severity,
        fired: false,
        reason: "근거 조항 미확인",
      });
      continue;
    }

    const hasCoordinates = !!clause && Number.isFinite(clause.page) && !!clause.bbox;
    const status = rule.requiresReview || !hasCoordinates ? "NEEDS_REVIEW" : "PROPOSED";

    // 계산 참조는 실제 계산 결과가 있는 키만 남긴다.
    const calcKeys = outcome.calcKeys.filter((k) => calcByKey.has(k));

    const message = sanitizeLanguage(outcome.message);
    const request = outcome.request
      ? { ask: sanitizeLanguage(outcome.request.ask), suggestion: sanitizeLanguage(outcome.request.suggestion) }
      : null;

    findings.push({
      id: `${rule.code}-${clause?.id ?? "doc"}`,
      ruleCode: rule.code,
      ruleName: rule.name,
      category: rule.category,
      severity: rule.severity,
      status,
      message,
      evidence: {
        clauseId: clause?.id ?? null,
        clauseNo: clause?.clauseNo ?? null,
        page: clause?.page ?? null,
        quote,
        bbox: clause?.bbox ?? null,
      },
      calcKeys,
      request,
      policyLine: rule.policyLine,
      score: SEVERITY_SCORE[rule.severity] + calcKeys.length,
    });

    ruleTable.push({
      code: rule.code,
      name: rule.name,
      severity: rule.severity,
      fired: true,
      reason: clause ? `${clause.clauseNo} 근거` : "확인 필요",
    });
  }

  findings.sort((a, b) => {
    const sev = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (sev !== 0) return sev;
    const page = (a.evidence.page ?? 99) - (b.evidence.page ?? 99);
    if (page !== 0) return page;
    return a.ruleCode.localeCompare(b.ruleCode);
  });

  const count = (s: Severity) => findings.filter((f) => f.severity === s).length;
  const exposure = exposureTotal(calc);

  const hashSource = JSON.stringify({
    facts,
    clauses: clauses.map((c) => [c.clauseNo, c.text]),
    previous: previous?.monthlyAmount ?? null,
    policy,
    findings: findings.map((f) => [f.ruleCode, f.status, f.message, f.calcKeys]),
    calc: calc.map((c) => [c.key, c.value]),
  });

  return {
    documentId: input.documentId,
    documentTitle: input.documentTitle,
    vendorName: input.vendorName,
    generatedAt: new Date().toISOString(),
    clauses,
    facts,
    previous,
    next,
    policy,
    calc,
    findings,
    skippedRules: skipped,
    summary: {
      high: count("HIGH"),
      medium: count("MEDIUM"),
      low: count("LOW"),
      info: count("INFO"),
      total: findings.length,
      needsReview: findings.filter((f) => f.status === "NEEDS_REVIEW").length,
      exposure,
      exposureLabel: `${formatKRW(exposure)}원`,
    },
    ruleTable,
    meta: {
      engineVersion: "0.1.0",
      mathBy: "code",
      llmUsedFor: [],
      determinismHash: stableHash(hashSource),
    },
  };
}

// sentenceOf를 다른 모듈(추출기)에서도 쓸 수 있게 재노출
export { sentenceOf };
