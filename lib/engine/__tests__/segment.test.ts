import { describe, expect, it } from "vitest";

import { analyzeText } from "../analyze";
import { buildDemoAnalysis, DEMO_CLAUSES, DEMO_POLICY, DEMO_PREVIOUS } from "../preset";
import { extractFacts, segmentClauses, toPages } from "../segment";

const CONTRACT_TEXT = DEMO_CLAUSES.map((c) => `${c.clauseNo} (${c.heading})\n${c.text}`).join("\n\n");

describe("segment — 조항 분할", () => {
  it("제n조 기준으로 나누고 번호를 정규화한다", () => {
    const clauses = segmentClauses([{ page: 1, text: CONTRACT_TEXT }]);
    expect(clauses).toHaveLength(12);
    expect(clauses[0].clauseNo).toBe("제1조");
    expect(clauses[4].clauseNo).toBe("제5조");
    expect(clauses[4].heading).toBe("계약기간");
  });

  it("'제9조의2' 같은 가지번호도 하나의 조항으로 잡는다", () => {
    const clauses = segmentClauses([
      { page: 1, text: "제9조 (해지) 계약을 중도해지할 수 있습니다. 제9조의2 (위약금) 위약금은 잔여금액의 10%입니다. 제10조 (기타) 준거법은 대한민국 법률에 따릅니다." },
    ]);
    expect(clauses.map((c) => c.clauseNo)).toEqual(["제9조", "제9조의2", "제10조"]);
  });

  it("조항이 없으면 빈 배열(추측하지 않음)", () => {
    expect(segmentClauses([{ page: 1, text: "그냥 문장입니다. 조항 번호가 없습니다." }])).toHaveLength(0);
  });

  it("페이지 구분자와 가상 페이지 분할", () => {
    expect(toPages("가\f나\f다")).toHaveLength(3);
    expect(toPages("가".repeat(4000))).toHaveLength(3);
  });
});

describe("segment — 사실값 추출", () => {
  const extraction = extractFacts(CONTRACT_TEXT, "한빛오피스솔루션 주식회사");

  it("핵심 8개 필드를 모두 찾는다(신뢰도 1.0)", () => {
    expect(extraction.facts.monthlyAmount).toBe(130000);
    expect(extraction.facts.termMonths).toBe(36);
    expect(extraction.facts.autoRenewMonths).toBe(12);
    expect(extraction.facts.penaltyRate).toBeCloseTo(0.3, 6);
    expect(extraction.facts.delayLiability).toBe("exempt");
    expect(extraction.facts.liabilityCapMonths).toBe(1);
    expect(extraction.facts.paymentDays).toBe(30);
    expect(extraction.facts.quantity).toBe(15);
    expect(extraction.confidence).toBe(1);
  });

  it("유지보수 별도 부담을 인식한다", () => {
    expect(extraction.facts.maintenanceIncluded).toBe(false);
  });

  it("숫자가 없는 문서는 null로 남기고 신뢰도를 낮춘다", () => {
    const poor = extractFacts("제1조 목적\n이 계약은 테스트용입니다.");
    expect(poor.facts.monthlyAmount).toBeNull();
    expect(poor.confidence).toBeLessThan(0.3);
  });
});

describe("analyzeText — 업로드 경로가 같은 엔진을 쓴다", () => {
  it("붙여넣은 계약서에서 HIGH 4건을 찾는다(프리셋과 동일 판정)", () => {
    const out = analyzeText({
      text: CONTRACT_TEXT,
      title: "붙여넣은 계약서",
      vendorName: "한빛오피스솔루션 주식회사",
      previous: DEMO_PREVIOUS,
      policy: DEMO_POLICY,
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const preset = buildDemoAnalysis();
    const highOf = (r: typeof out.result) => r.findings.filter((f) => f.severity === "HIGH").map((f) => f.ruleCode).sort();
    expect(highOf(out.result)).toEqual(highOf(preset));
    expect(out.extraction.clauseCount).toBe(12);
    expect(out.extraction.confidence).toBe(1);
  });

  it("조항이 2개 미만이면 PARSE_LOW_CONFIDENCE로 중단한다", () => {
    const out = analyzeText({ text: "이 문서에는 조항 번호가 없습니다. ".repeat(5), policy: DEMO_POLICY });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.error.code).toBe("PARSE_LOW_CONFIDENCE");
  });

  it("빈 입력은 EMPTY_INPUT", () => {
    const out = analyzeText({ text: "  ", policy: DEMO_POLICY });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.error.code).toBe("EMPTY_INPUT");
  });
});
