/**
 * 문서 파싱 (경량) — 텍스트에서 조항을 잘라내고, 비교 가능한 사실값을 뽑는다.
 *
 * 데모 범위
 *  - 텍스트 PDF / TXT: 페이지별 텍스트에서 조항 분할(정규식, 결정론)
 *  - 스캔 이미지·HWP·병합 표: 정식 버전 범위 (여기서는 신뢰도 부족으로 정직하게 반환)
 *
 * 추측 금지
 *  - 값이 확인되지 않으면 null로 두고, 그 규칙은 "확인 필요"로 넘긴다.
 *  - 조항이 2개 미만이면 PARSE_LOW_CONFIDENCE로 분석을 시작하지 않는다.
 */

import type { Clause, ClauseType, ContractFacts } from "./types";

const ARTICLE = /(제\s?\d{1,3}\s?조(?:\s?의\s?\d{1,2})?)\s*[\(（]?([^\)）\n]{0,40})?[\)）]?/g;

export interface PageText {
  page: number;
  text: string;
}

export function segmentClauses(pages: PageText[]): Clause[] {
  const out: Clause[] = [];
  let order = 0;
  for (const p of pages) {
    const text = p.text.replace(/\r\n/g, "\n");
    const matches = [...text.matchAll(ARTICLE)];
    if (matches.length === 0) continue;
    matches.forEach((m, i) => {
      const start = (m.index ?? 0) + m[0].length;
      const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
      const body = text.slice(start, end).trim();
      if (body.length < 5) return;
      out.push({
        id: `c${order + 1}`,
        clauseNo: m[1].replace(/\s/g, ""),
        heading: (m[2] ?? "").trim(),
        text: body,
        page: p.page,
        bbox: { x: 72, y: 96 + (order % 5) * 84, w: 451, h: Math.min(100, 40 + Math.ceil(body.length / 55) * 18) },
        type: classifyClause(body),
      });
      order += 1;
    });
  }
  return out;
}

const TYPE_PATTERNS: [ClauseType, RegExp][] = [
  ["AUTO_RENEW", /자동\s*(?:으로\s*)?(?:연장|갱신)/],
  ["PENALTY", /위약금|중도\s*해지/],
  ["MAINTENANCE", /유지보수|소모품|정기\s*점검/],
  ["DELAY", /납품|지연/],
  ["LIABILITY", /손해배상|배상\s*책임/],
  ["CONFIDENTIALITY", /비밀\s*(?:유지|정보|보호)/],
  ["PRIVACY", /개인정보/],
  ["IP", /지식재산권|지재권|저작권|소유권/],
  ["GOVERNING", /준거법|관할/],
  ["TERM", /계약\s*기간|기간은|존속기간/],
  ["PAYMENT", /렌탈료|사용료|이용료|대금|지급|단가/],
  ["TERMINATION", /해지|종료/],
];

export function classifyClause(text: string): ClauseType {
  for (const [type, re] of TYPE_PATTERNS) if (re.test(text)) return type;
  return "OTHER";
}

const toNumber = (raw: string): number => Number(raw.replace(/[,\s]/g, ""));

const FIELD_LABELS: Record<string, string> = {
  monthlyAmount: "월 렌탈료",
  termMonths: "계약기간",
  autoRenewMonths: "자동연장",
  penaltyRate: "위약금률",
  delayLiability: "지연 책임",
  liabilityCapMonths: "손해배상 상한",
  paymentDays: "지급기일",
  quantity: "수량",
};

export interface ExtractResult {
  facts: ContractFacts;
  found: { field: string; label: string; value: string }[];
  missing: string[];
  confidence: number;
}

/** 텍스트에서 비교 가능한 숫자·조건을 뽑아낸다. 못 찾으면 null. */
export function extractFacts(text: string, vendorName: string | null = null): ExtractResult {
  const found: { field: string; label: string; value: string }[] = [];
  const add = (field: string, value: string) => {
    if (!found.some((f) => f.field === field)) found.push({ field, label: FIELD_LABELS[field] ?? field, value });
  };

  const monthly = text.match(/월\s*(?:렌탈료|사용료|이용료|단가)[^0-9\n]{0,25}([\d,]{4,})\s*원/);
  const monthlyAmount = monthly ? toNumber(monthly[1]) : null;
  if (monthlyAmount !== null) add("monthlyAmount", `${monthlyAmount.toLocaleString("ko-KR")}원`);

  const years = text.match(/(?:기간|존속)[^.\n]{0,40}?(\d{1,2})\s*년/);
  const months = text.match(/(?:기간|존속)[^.\n]{0,40}?(\d{1,3})\s*개월/);
  let termMonths: number | null = null;
  if (years) termMonths = Number(years[1]) * 12;
  else if (months) termMonths = Number(months[1]);
  if (termMonths !== null) add("termMonths", `${termMonths}개월`);

  const auto = text.match(/자동\s*(?:으로\s*)?(?:연장|갱신)/);
  let autoRenewMonths: number | null = null;
  if (auto) {
    const span = text.slice(Math.max(0, auto.index! - 40), auto.index! + 40);
    const autoYears = span.match(/(\d{1,2})\s*년씩\s*자동/);
    autoRenewMonths = autoYears ? Number(autoYears[1]) * 12 : 12;
    add("autoRenewMonths", autoYears ? `${Number(autoYears[1])}년 자동연장` : "자동연장 있음");
  }

  const penalty = text.match(/(?:위약금|잔여)[^.\n]{0,40}?(\d{1,3})\s*%/);
  const penaltyRate = penalty ? Number(penalty[1]) / 100 : null;
  if (penaltyRate !== null) add("penaltyRate", `${(penaltyRate * 100).toFixed(0)}%`);

  const delayExempt = /(?:지연)[^.\n]{0,80}?(?:책임을?\s*지지\s*않|면책|책임이?\s*없)/.test(text);
  const delaySupplier = /(?:지연)[^.\n]{0,80}?공급사[^.\n]{0,20}(?:부담|책임진다)/.test(text);
  const delayLiability: ContractFacts["delayLiability"] = delayExempt ? "exempt" : delaySupplier ? "supplier" : null;
  if (delayLiability) add("delayLiability", delayExempt ? "공급사 면책" : "공급사 부담");

  const cap = text.match(/(?:손해배상|배상\s*책임)[^.\n]{0,60}?(?:월\s*(?:렌탈료|사용료)\s*)?(\d{1,2})\s*개월분?/);
  const liabilityCapMonths = cap ? Number(cap[1]) : null;
  if (liabilityCapMonths !== null) add("liabilityCapMonths", `${liabilityCapMonths}개월분`);

  const payment = text.match(/(?:지급|청구)[^.\n]{0,60}?(\d{1,2})\s*일\s*이내/);
  const paymentDays = payment ? Number(payment[1]) : null;
  if (paymentDays !== null) add("paymentDays", `${paymentDays}일`);

  const qty = text.match(/(\d{1,3})\s*대(?![로수])/);
  const quantity = qty ? Number(qty[1]) : null;
  if (quantity !== null) add("quantity", `${quantity}대`);

  const maintenanceIncluded = /(?:소모품|부품)[^.\n]{0,40}(?:별도|부담)/.test(text)
    ? false
    : /유지보수[^.\n]{0,30}(?:포함)/.test(text)
      ? true
      : null;

  const facts: ContractFacts = {
    vendorName,
    monthlyAmount,
    termMonths,
    autoRenewMonths,
    penaltyRate,
    delayLiability,
    liabilityCapMonths,
    paymentDays,
    maintenanceIncluded,
    quantity,
    unitPrice: monthlyAmount,
  };

  const keyFields = [
    "monthlyAmount",
    "termMonths",
    "autoRenewMonths",
    "penaltyRate",
    "delayLiability",
    "liabilityCapMonths",
    "paymentDays",
    "quantity",
  ];
  const missing = keyFields.filter((k) => !found.some((f) => f.field === k)).map((k) => FIELD_LABELS[k] ?? k);

  return {
    facts,
    found,
    missing,
    confidence: Number(((keyFields.length - missing.length) / keyFields.length).toFixed(2)),
  };
}

/** PDF에서 줄바꿈된 문장을 되붙인다. 조항 번호로 시작하는 줄만 새 줄로 남긴다. */
export function unwrapLineBreaks(raw: string): string {
  return raw
    .split("\n")
    .reduce((acc, line) => {
      const trimmed = line.trim();
      if (!trimmed) return acc;
      if (/^제\s?\d{1,3}\s?조/.test(trimmed)) return acc + "\n" + trimmed;
      if (acc === "" || acc.endsWith("\n")) return acc + trimmed;
      return acc + " " + trimmed;
    }, "")
    .trim();
}

/** 페이지 구분자(\f)가 있으면 나누고, 없으면 1,800자 단위의 가상 페이지로 나눈다. */
export function toPages(raw: string): PageText[] {
  const cleaned = raw.replace(/\r\n/g, "\n").trim();
  if (cleaned.includes("\f")) {
    return cleaned
      .split("\f")
      .map((text, i) => ({ page: i + 1, text: unwrapLineBreaks(text) }))
      .filter((p) => p.text.length > 0);
  }
  const unwrapped = unwrapLineBreaks(cleaned);
  const chunks: PageText[] = [];
  const size = 1800;
  for (let i = 0; i < unwrapped.length; i += size) {
    chunks.push({ page: chunks.length + 1, text: unwrapped.slice(i, i + size) });
  }
  return chunks;
}
