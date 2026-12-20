import { describe, expect, it } from "vitest";

import { buildEmailDraft } from "../email";
import { buildDemoAnalysis, recommendedApprovalIds } from "../preset";
import { assertNoLegalAdvice, FORBIDDEN_TERMS } from "../evaluate";

const OPTIONS = {
  buyerCompany: "테크윈 주식회사",
  senderName: "박준영",
  senderTitle: "구매팀",
  contactEmail: "purchasing@techwin.example",
  contactPhone: "02-555-0100",
  todayISO: "2026-12-09",
  replyDays: 7,
};

describe("email — 승인된 항목만 인용", () => {
  const result = buildDemoAnalysis();
  const approved = recommendedApprovalIds(result);
  const draft = buildEmailDraft(result, approved, OPTIONS);

  it("추천 승인 3건이 잡힌다(단가·위약금·자동연장)", () => {
    expect(approved).toHaveLength(3);
    expect(draft.approvedCount).toBe(3);
    expect(draft.generatedFrom.sort()).toEqual(["AUTO_RENEW_PRESENT", "PENALTY_OVER", "PRICE_INCREASE_OVER"]);
  });

  it("제목에 공급사명과 문서명이 들어간다", () => {
    expect(draft.subject).toContain("한빛오피스솔루션");
    expect(draft.subject).toContain("조건 조정 요청");
  });

  it("승인된 조항의 원문 인용이 그대로 들어간다", () => {
    const priceFinding = result.findings.find((f) => f.ruleCode === "PRICE_INCREASE_OVER")!;
    expect(draft.body).toContain(priceFinding.evidence.quote);
    expect(draft.citedClauses).toContain("제4조");
  });

  it("승인하지 않은 조항의 인용은 들어가지 않는다", () => {
    const delay = result.findings.find((f) => f.ruleCode === "DELAY_LIABILITY_EXEMPT")!;
    expect(draft.body).not.toContain(delay.evidence.quote);
  });

  it("회신 기한이 기준일 + 7일로 계산된다", () => {
    expect(draft.body).toContain("2026년 12월 16일(수)");
  });

  it("법률 판단 표현이 한 건도 없다", () => {
    const all = draft.subject + "\n" + draft.body;
    for (const term of FORBIDDEN_TERMS) expect(all.includes(term), term).toBe(false);
    expect(() => assertNoLegalAdvice(all)).not.toThrow();
  });

  it("승인 0건이면 인용 없는 초안이 된다(화면에서는 버튼 비활성)", () => {
    const empty = buildEmailDraft(result, [], OPTIONS);
    expect(empty.approvedCount).toBe(0);
    expect(empty.citedClauses).toHaveLength(0);
    expect(empty.body).not.toContain("계약 내용:");
  });

  it("같은 입력이면 같은 초안이 나온다(결정론)", () => {
    const again = buildEmailDraft(buildDemoAnalysis(), approved, OPTIONS);
    expect(again.body).toBe(draft.body);
    expect(again.subject).toBe(draft.subject);
  });
});
