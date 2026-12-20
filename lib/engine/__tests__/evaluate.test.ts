import { describe, expect, it } from "vitest";

import { FORBIDDEN_TERMS, evaluate, sanitizeLanguage } from "../evaluate";
import { RULES, RULE_COUNT } from "../rules";
import { buildDemoAnalysis, DEMO_CLAUSES, DEMO_FACTS, DEMO_NEXT, DEMO_POLICY, DEMO_PREVIOUS } from "../preset";

const result = buildDemoAnalysis();

describe("rules — 규칙 팩", () => {
  it("규칙 15개가 정의되어 있고 코드가 중복되지 않는다", () => {
    expect(RULE_COUNT).toBe(15);
    const codes = new Set(RULES.map((r) => r.code));
    expect(codes.size).toBe(15);
  });

  it("모든 규칙이 확인 대상과 사내 기준을 문장으로 갖는다", () => {
    for (const rule of RULES) {
      expect(rule.intent.length).toBeGreaterThan(10);
      expect(rule.policyLine).toContain("사내");
    }
  });

  it("규칙 문구에 법률 판단 표현이 없다", () => {
    for (const rule of RULES) {
      const all = `${rule.name} ${rule.intent} ${rule.policyLine}`;
      for (const term of FORBIDDEN_TERMS) expect(all.includes(term), `${rule.code}:${term}`).toBe(false);
    }
  });
});

describe("evaluate — 데모 계약 판정", () => {
  it("위험 4 · 주의 2 · 확인필요 1", () => {
    expect(result.summary.high).toBe(4);
    expect(result.summary.medium).toBe(2);
    expect(result.summary.info).toBe(1);
    expect(result.summary.total).toBe(7);
    expect(result.summary.needsReview).toBe(1);
  });

  it("HIGH 4건은 단가·자동연장·위약금·지연면책", () => {
    const high = result.findings.filter((f) => f.severity === "HIGH").map((f) => f.ruleCode);
    expect(high.sort()).toEqual(
      ["PRICE_INCREASE_OVER", "AUTO_RENEW_PRESENT", "PENALTY_OVER", "DELAY_LIABILITY_EXEMPT"].sort(),
    );
  });

  it("MEDIUM 2건은 기간 초과·손해배상 상한", () => {
    const medium = result.findings.filter((f) => f.severity === "MEDIUM").map((f) => f.ruleCode);
    expect(medium.sort()).toEqual(["TERM_OVER_MAX", "LIABILITY_CAP_LOW"].sort());
  });

  it("각 위험은 근거 조항 번호·페이지·인용문을 가진다", () => {
    for (const f of result.findings) {
      if (f.status === "NEEDS_REVIEW" && f.evidence.quote === "") continue;
      expect(f.evidence.clauseNo, f.ruleCode).toMatch(/^제\d+조/);
      expect(f.evidence.page, f.ruleCode).toBeGreaterThan(0);
      expect(f.evidence.bbox, f.ruleCode).not.toBeNull();
    }
  });

  it("인용문은 원문 조항에 그대로 존재한다(환각 차단)", () => {    for (const f of result.findings) {
      if (!f.evidence.quote) continue;
      const clause = DEMO_CLAUSES.find((c) => c.id === f.evidence.clauseId);
      expect(clause, f.ruleCode).toBeDefined();
      expect(clause!.text.includes(f.evidence.quote), f.ruleCode).toBe(true);
    }
  });

  it("근거 없는 판정은 만들지 않는다(PROPOSED는 quote 필수)", () => {
    for (const f of result.findings.filter((x) => x.status === "PROPOSED")) {
      expect(f.evidence.quote.length, f.ruleCode).toBeGreaterThan(5);
    }
  });

  it("모든 판정 문구에 법률 표현이 없다", () => {
    for (const f of result.findings) {
      for (const term of FORBIDDEN_TERMS) {
        expect(f.message.includes(term), `${f.ruleCode}:${term}`).toBe(false);
        if (f.request) {
          expect(f.request.ask.includes(term), `${f.ruleCode}:ask:${term}`).toBe(false);
          expect(f.request.suggestion.includes(term), `${f.ruleCode}:sug:${term}`).toBe(false);
        }
      }
    }
  });

  it("계산 참조는 실제 계산 결과와 연결된다", () => {
    const keys = new Set(result.calc.map((c) => c.key));
    for (const f of result.findings) for (const k of f.calcKeys) expect(keys.has(k), `${f.ruleCode}:${k}`).toBe(true);
  });

  it("정량 노출 합계 2,744,000원", () => {
    expect(result.summary.exposure).toBe(2744000);
    expect(result.summary.exposureLabel).toBe("2,744,000원");
  });

  it("규칙 표는 15행이고 7건이 발동으로 표시된다", () => {
    expect(result.ruleTable).toHaveLength(15);
    expect(result.ruleTable.filter((r) => r.fired)).toHaveLength(7);
  });

  it("계산은 코드가 한다고 명시된다", () => {
    expect(result.meta.mathBy).toBe("code");
    expect(result.meta.llmUsedFor).toHaveLength(0);
  });
});

describe("evaluate — 반복 실행 동일성", () => {
  it("같은 입력 3회 실행 → 같은 판정·같은 해시", () => {
    const runs = [1, 2, 3].map(() =>
      evaluate({
        documentId: "doc_contract_2026",
        documentTitle: "2026년 사무용 복합기 렌탈 계약서(갱신)",
        vendorName: "한빛오피스솔루션 주식회사",
        clauses: DEMO_CLAUSES,
        facts: DEMO_FACTS,
        previous: DEMO_PREVIOUS,
        next: DEMO_NEXT,
        policy: DEMO_POLICY,
      }),
    );
    const fingerprints = runs.map((r) => r.meta.determinismHash);
    expect(new Set(fingerprints).size).toBe(1);
    expect(JSON.stringify(runs[0].findings)).toBe(JSON.stringify(runs[2].findings));
  });

  it("입력이 바뀌면 해시가 바뀐다", () => {
    const changed = evaluate({
      documentId: "doc_contract_2026",
      documentTitle: "2026년 사무용 복합기 렌탈 계약서(갱신)",
      vendorName: "한빛오피스솔루션 주식회사",
      clauses: DEMO_CLAUSES,
      facts: { ...DEMO_FACTS, monthlyAmount: 120000 },
      previous: DEMO_PREVIOUS,
      next: DEMO_NEXT,
      policy: DEMO_POLICY,
    });
    expect(changed.meta.determinismHash).not.toBe(result.meta.determinismHash);
  });
});

describe("evaluate — 방어 로직", () => {
  it("법률 표현은 치환된다", () => {
    expect(sanitizeLanguage("이 조항은 위법입니다")).toContain("사내 기준 초과");
    expect(sanitizeLanguage("독소조항")).toContain("비용·운영 리스크 조항");
  });

  it("근거 조항이 하나도 없는 문서는 판정 없이 확인 필요로 남는다", async () => {
    const { evaluate: run } = await import("../evaluate");
    const empty = run({
      documentId: "doc_empty",
      documentTitle: "빈 문서",
      vendorName: "공급사 미확인",
      clauses: [],
      facts: {
        vendorName: null,
        monthlyAmount: null,
        termMonths: null,
        autoRenewMonths: null,
        penaltyRate: null,
        delayLiability: null,
        liabilityCapMonths: null,
        paymentDays: null,
        maintenanceIncluded: null,
        quantity: null,
        unitPrice: null,
      },
      previous: null,
      next: null,
      policy: DEMO_POLICY,
    });
    expect(empty.findings.filter((f) => f.status === "PROPOSED")).toHaveLength(0);
    expect(empty.summary.high).toBe(0);
  });
});

describe("evaluate — 근거 조항 선택", () => {
  it("규칙별 근거 조항이 주제에 맞는 조항이다(스쳐 지나간 단어를 근거로 잡지 않음)", () => {
    const clauseOf = (code: string) => result.findings.find((f) => f.ruleCode === code)?.evidence.clauseNo;
    expect(clauseOf("PRICE_INCREASE_OVER")).toBe("제4조");
    expect(clauseOf("TERM_OVER_MAX")).toBe("제5조");
    expect(clauseOf("AUTO_RENEW_PRESENT")).toBe("제7조");
    expect(clauseOf("MAINTENANCE_EXCLUDED")).toBe("제8조");
    expect(clauseOf("PENALTY_OVER")).toBe("제9조");
    expect(clauseOf("DELAY_LIABILITY_EXEMPT")).toBe("제10조");
    expect(clauseOf("LIABILITY_CAP_LOW")).toBe("제11조");
  });
});
