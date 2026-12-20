/**
 * ProcureMate AI — 공용 판정·계산 엔진 타입.
 *
 * 이 디렉터리는 React/Next를 import하지 않습니다.
 * 같은 파일을 웹 화면(Next.js)과 배치 워커(추후 FastAPI/Node)에서 그대로 재사용합니다.
 */

export type ClauseType =
  | "TERM"
  | "PAYMENT"
  | "AUTO_RENEW"
  | "TERMINATION"
  | "PENALTY"
  | "DELAY"
  | "LIABILITY"
  | "MAINTENANCE"
  | "CONFIDENTIALITY"
  | "PRIVACY"
  | "IP"
  | "GOVERNING"
  | "OTHER";

export type Severity = "HIGH" | "MEDIUM" | "LOW" | "INFO";

export type FindingStatus = "PROPOSED" | "APPROVED" | "EDITED" | "REJECTED" | "NEEDS_REVIEW";

export interface BBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Clause {
  id: string;
  clauseNo: string;
  heading: string;
  text: string;
  page: number;
  bbox: BBox;
  type: ClauseType;
}

/** 견적서 1장(또는 계약 조건 요약) — 비교 기준선. */
export interface Quote {
  id: string;
  vendorName: string;
  issuedAt: string;
  termMonths: number;
  monthlyAmount: number;
  autoRenewMonths: number;
  penaltyRate: number;
  delayLiability: "supplier" | "exempt" | "none";
  liabilityCapMonths: number;
  paymentDays: number;
  maintenanceIncluded: boolean;
  quantity: number;
  unitPrice: number;
  items: QuoteItem[];
}

export interface QuoteItem {
  name: string;
  unit: string;
  qty: number;
  unitPrice: number;
  amount: number;
}

/** 계약·견적에서 코드로 뽑아낸 비교 가능한 사실값. 없으면 null(추측하지 않음). */
export interface ContractFacts {
  vendorName: string | null;
  monthlyAmount: number | null;
  termMonths: number | null;
  autoRenewMonths: number | null;
  penaltyRate: number | null;
  delayLiability: "supplier" | "exempt" | "none" | null;
  liabilityCapMonths: number | null;
  paymentDays: number | null;
  maintenanceIncluded: boolean | null;
  quantity: number | null;
  unitPrice: number | null;
}

/** 사내 구매·운영 기준표. 법률 판단이 아니라 고객이 정한 내부 기준입니다. */
export interface PurchasePolicy {
  id: string;
  name: string;
  maxPriceIncrease: number;
  maxTermMonths: number;
  maxPenaltyRate: number;
  maxPaymentDays: number;
  minLiabilityCapMonths: number;
  allowAutoRenew: boolean;
  requireMaintenanceIncluded: boolean;
  updatedAt: string;
}

export interface CalcResult {
  key: string;
  label: string;
  formula: string;
  inputs: Record<string, number>;
  value: number;
  unit: "KRW" | "PERCENT" | "MONTHS" | "COUNT";
  displayValue: string;
  note?: string;
}

export interface Evidence {
  clauseId: string | null;
  clauseNo: string | null;
  page: number | null;
  quote: string;
  bbox: BBox | null;
}

export interface RequestDraft {
  ask: string;
  suggestion: string;
}

export interface Finding {
  id: string;
  ruleCode: string;
  ruleName: string;
  category: ClauseType;
  severity: Severity;
  status: FindingStatus;
  message: string;
  evidence: Evidence;
  calcKeys: string[];
  request: RequestDraft | null;
  policyLine: string;
  score: number;
}

export interface SkippedRule {
  ruleCode: string;
  reason: string;
}

export interface AnalysisInput {
  documentId: string;
  documentTitle: string;
  vendorName: string;
  clauses: Clause[];
  facts: ContractFacts;
  previous: Quote | null;
  next: Quote | null;
  policy: PurchasePolicy;
}

export interface AnalysisResult {
  documentId: string;
  documentTitle: string;
  vendorName: string;
  generatedAt: string;
  clauses: Clause[];
  facts: ContractFacts;
  previous: Quote | null;
  next: Quote | null;
  policy: PurchasePolicy;
  calc: CalcResult[];
  findings: Finding[];
  skippedRules: SkippedRule[];
  summary: {
    high: number;
    medium: number;
    low: number;
    info: number;
    total: number;
    needsReview: number;
    exposure: number;
    exposureLabel: string;
  };
  /** 규칙 15개 중 발동/미발동 — 심사위원이 "왜 이 조항은 위험이 아닌가"를 확인하는 표. */
  ruleTable: { code: string; name: string; severity: Severity; fired: boolean; reason: string }[];
  meta: {
    engineVersion: string;
    mathBy: "code" | "llm";
    llmUsedFor: string[];
    determinismHash: string;
  };
}

export type AnalyzeErrorCode = "PARSE_LOW_CONFIDENCE" | "UNSUPPORTED_FILE" | "FILE_TOO_LARGE" | "EMPTY_INPUT";
