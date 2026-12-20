import { describe, expect, it } from "vitest";

import { maskPII, maskSegments, toLlmPayload } from "../mask";
import { DEMO_CLAUSES } from "../preset";

describe("mask — 개인정보 마스킹", () => {
  it("사업자등록번호: 123-45-67890 → 123-**-*****", () => {
    const r = maskPII("사업자등록번호는 123-45-67890 입니다.");
    expect(r.text).toContain("123-**-*****");
    expect(r.text).not.toContain("45-67890");
  });

  it("계좌번호: 110-123-456789 → 110-***-******", () => {
    const r = maskPII("계좌 110-123-456789로 지급");
    expect(r.text).toContain("110-***-******");
  });

  it("휴대폰번호: 010-1234-5678 → 010-****-****", () => {
    const r = maskPII("연락처 010-1234-5678");
    expect(r.text).toContain("010-****-****");
  });

  it("이메일: mkim@hanbit-office.example → mk***@ha***", () => {
    const r = maskPII("이메일 mkim@hanbit-office.example 입니다");
    expect(r.text).toContain("mk***@ha***");
    expect(r.text).not.toContain("mkim@");
  });

  it("주민등록번호도 가린다", () => {
    const r = maskPII("주민번호 900101-1234567");
    expect(r.text).toContain("900***-*******");
  });

  it("여러 건을 한 번에 찾고 종류별로 센다", () => {
    const text = "사업자 123-45-67890, 담당 010-1234-5678, 메일 a.b@corp.example, 계좌 110-123-456789";
    const r = maskPII(text);
    expect(r.total).toBe(4);
    expect(r.counts.BIZ).toBe(1);
    expect(r.counts.PHONE).toBe(1);
    expect(r.counts.EMAIL).toBe(1);
    expect(r.counts.ACCOUNT).toBe(1);
  });

  it("데모 계약서 제2조에서 개인정보 4건을 찾아낸다", () => {
    const clause = DEMO_CLAUSES.find((c) => c.id === "c2")!;
    const r = maskPII(clause.text);
    expect(r.counts.BIZ).toBe(2);
    expect(r.counts.PHONE).toBe(1);
    expect(r.counts.EMAIL).toBe(1);
    expect(r.counts.ACCOUNT).toBe(1);
  });

  it("마스킹은 원문 길이를 유지한다(좌표가 흐트러지지 않음)", () => {
    const text = "사업자 123-45-67890 담당 010-1234-5678";
    const r = maskPII(text);
    expect(r.text.length).toBe(text.length);
  });

  it("마스킹 결과를 조각으로 되돌려 하이라이트할 수 있다", () => {
    const text = "담당자 010-1234-5678 연락";
    const segments = maskSegments(text);
    expect(segments.map((s) => s.value).join("")).toBe(maskPII(text).text);
    expect(segments.some((s) => s.kind === "pii" && s.type === "PHONE")).toBe(true);
  });

  it("LLM 전송본에는 원본 개인정보가 남지 않는다", () => {
    const clause = DEMO_CLAUSES.find((c) => c.id === "c2")!;
    const payload = toLlmPayload(clause.text);
    expect(payload).not.toContain("123-45-67890");
    expect(payload).not.toContain("010-1234-5678");
    expect(payload).not.toContain("mkim@hanbit-office.example");
  });
});
