/**
 * 데모 프리셋 — 사무용 복합기 렌탈 계약(2025 → 2026 갱신).
 * 같은 파일을 3번 실행해도 같은 결과가 나오는 "고정 입력"입니다.
 */

import contractData from "@/data/demo/contract_2026.json";
import quote2025Data from "@/data/demo/quote_2025.json";
import quote2026Data from "@/data/demo/quote_2026.json";
import policyData from "@/data/demo/policy.json";
import { evaluate } from "./evaluate";
import type { AnalysisResult, Clause, ContractFacts, PurchasePolicy, Quote } from "./types";

export const DEMO_CONTRACT = contractData;
export const DEMO_PREVIOUS = quote2025Data as unknown as Quote;
export const DEMO_NEXT = quote2026Data as unknown as Quote;
export const DEMO_POLICY = policyData as PurchasePolicy;

export const BUYER = {
  company: "테크윈 주식회사",
  senderName: "박준영",
  senderTitle: "구매팀",
  contactEmail: "purchasing@techwin.example",
  contactPhone: "02-555-0100",
  vendorContactName: "김민수 과장",
};

/** 데모 계약서에서 코드로 확정한 사실값 (파싱 결과를 사람이 검토한 상태와 동일) */
export const DEMO_FACTS: ContractFacts = {
  vendorName: "한빛오피스솔루션 주식회사",
  monthlyAmount: 130000,
  termMonths: 36,
  autoRenewMonths: 12,
  penaltyRate: 0.3,
  delayLiability: "exempt",
  liabilityCapMonths: 1,
  paymentDays: 30,
  maintenanceIncluded: false,
  quantity: 15,
  unitPrice: 130000,
};

export const DEMO_CLAUSES = contractData.clauses as Clause[];

/** 1클릭 데모의 기본 승인 추천: 단가 · 위약금 · 자동연장 (금액·통제권에 직결) */
export const RECOMMENDED_APPROVAL_CODES = ["PRICE_INCREASE_OVER", "PENALTY_OVER", "AUTO_RENEW_PRESENT"];

export function buildDemoAnalysis(): AnalysisResult {
  return evaluate({
    documentId: DEMO_CONTRACT.id,
    documentTitle: DEMO_CONTRACT.title,
    vendorName: DEMO_CONTRACT.vendorName,
    clauses: DEMO_CLAUSES,
    facts: DEMO_FACTS,
    previous: DEMO_PREVIOUS,
    next: DEMO_NEXT,
    policy: DEMO_POLICY,
  });
}

/** 데모 실행 결과는 모듈 로드 시 1회 계산해 캐시한다(같은 결과 보장). */
let cached: AnalysisResult | null = null;
export function getDemoAnalysis(): AnalysisResult {
  if (!cached) cached = buildDemoAnalysis();
  return cached;
}

export function recommendedApprovalIds(result: AnalysisResult): string[] {
  return result.findings
    .filter((f) => RECOMMENDED_APPROVAL_CODES.includes(f.ruleCode) && f.status === "PROPOSED")
    .map((f) => f.id);
}
