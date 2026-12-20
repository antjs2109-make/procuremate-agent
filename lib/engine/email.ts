/**
 * 수정 요청 메일 초안 — 승인된 Finding만 인용한다.
 *
 * 원칙
 *  - 근거 인용은 원문 조항 문장을 그대로 복사한다(요약·변형 금지).
 *  - 요청은 "사내 기준과의 차이"를 근거로 한 조정 요청 문장으로 쓴다.
 *  - 법률 판단·위협으로 읽힐 표현은 쓰지 않는다(assertNoLegalAdvice로 검증).
 *  - 발송 기능은 없다. 복사·PDF 내보내기까지만.
 */

import { formatKRW } from "./calc";
import { assertNoLegalAdvice, sanitizeLanguage } from "./evaluate";
import type { AnalysisResult, Finding } from "./types";

export interface EmailOptions {
  buyerCompany: string;
  senderName: string;
  senderTitle: string;
  contactEmail?: string;
  contactPhone?: string;
  /** 기준일 (YYYY-MM-DD) — 회신 기한 계산에만 쓴다. */
  todayISO: string;
  replyDays?: number;
  vendorContactName?: string;
}

export interface EmailDraft {
  subject: string;
  body: string;
  approvedCount: number;
  citedClauses: string[];
  generatedFrom: string[];
}

const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];

export function koreanDate(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getUTCFullYear()}년 ${String(d.getUTCMonth() + 1).padStart(2, "0")}월 ${String(d.getUTCDate()).padStart(2, "0")}일(${WEEKDAY[d.getUTCDay()]})`;
}

function addDays(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function buildEmailDraft(
  result: AnalysisResult,
  approvedIds: string[],
  options: EmailOptions,
): EmailDraft {
  const approved = result.findings.filter((f) => approvedIds.includes(f.id));
  const replyDays = options.replyDays ?? 7;
  const due = koreanDate(addDays(options.todayISO, replyDays));

  const subject = `[${result.vendorName}] ${result.documentTitle.replace(/\s*계약서.*$/, "")} 관련 조건 조정 요청 (검토 결과 송부)`;

  const lines: string[] = [];
  lines.push(
    `안녕하세요, ${options.buyerCompany} ${options.senderTitle} ${options.senderName}입니다.`,
  );
  lines.push("");
  lines.push(
    `${result.documentTitle}와 관련하여, 당사 사내 구매 기준과 직전 계약 조건을 기준으로 검토한 결과를 아래와 같이 정리했습니다. 아래 항목의 조정을 요청드립니다.`,
  );
  lines.push("");

  approved.forEach((finding: Finding, index: number) => {
    lines.push(`${index + 1}. ${finding.ruleName}${finding.evidence.clauseNo ? ` (${finding.evidence.clauseNo})` : ""}`);
    if (finding.evidence.quote) {
      lines.push(`   - 계약 내용: "${finding.evidence.quote}"`);
    }
    lines.push(`   - 검토 의견: ${finding.message}`);
    if (finding.calcKeys.length > 0) {
      const calcs = result.calc.filter((c) => finding.calcKeys.includes(c.key));
      for (const c of calcs.slice(0, 2)) {
        lines.push(`     · ${c.label}: ${c.displayValue} (산식: ${c.formula})`);
      }
    }
    if (finding.request) {
      lines.push(`   - 요청 사항: ${finding.request.ask}`);
      lines.push(`   - 대안 문구 예시: "${finding.request.suggestion}"`);
    }
    lines.push(`   - 당사 기준: ${finding.policyLine}`);
    lines.push("");
  });

  lines.push(
    `위 항목에 대한 검토 결과를 ${due}까지 회신해 주시기 바랍니다. 일정이 어려우시면 가능한 일정을 알려 주시면 조정하겠습니다.`,
  );
  lines.push("");
  lines.push("감사합니다.");
  lines.push("");
  lines.push(`${options.buyerCompany} ${options.senderTitle} ${options.senderName} 드림`);
  if (options.contactPhone) lines.push(`연락처: ${options.contactPhone}`);
  if (options.contactEmail) lines.push(`이메일: ${options.contactEmail}`);
  lines.push("");
  lines.push("---");
  lines.push(
    `본 메일 초안은 담당자가 승인한 ${approved.length}개 항목만 근거로 작성되었습니다. 검토 결과의 숫자는 계약·견적 문서의 값으로 계산되었습니다.`,
  );

  const body = sanitizeLanguage(lines.join("\n"));
  assertNoLegalAdvice(body, subject);

  return {
    subject,
    body,
    approvedCount: approved.length,
    citedClauses: approved.map((f) => f.evidence.clauseNo).filter((v): v is string => !!v),
    generatedFrom: approved.map((f) => f.ruleCode),
  };
}

/** 메일에 넣을 요약 숫자 (심사위원용 미리보기) */
export function draftSummary(draft: EmailDraft, result: AnalysisResult): string {
  const exposure = formatKRW(result.summary.exposure);
  return `${draft.approvedCount}개 항목 · 정량 노출 ${exposure}원`;
}
