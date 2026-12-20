/**
 * 텍스트·문서 분석 진입점 — 업로드/붙여넣기 경로.
 * 데모 프리셋과 동일한 evaluate()를 그대로 사용한다(판정 로직 단일).
 */

import { evaluate } from "./evaluate";
import { extractFacts, segmentClauses, toPages } from "./segment";
import type { AnalysisResult, AnalyzeErrorCode, PurchasePolicy, Quote } from "./types";

export interface AnalyzeTextInput {
  text: string;
  title?: string;
  vendorName?: string;
  previous?: Quote | null;
  next?: Quote | null;
  policy: PurchasePolicy;
}

export type AnalyzeTextOutput =
  | {
      ok: true;
      result: AnalysisResult;
      extraction: { confidence: number; found: { field: string; label: string; value: string }[]; missing: string[]; clauseCount: number };
    }
  | { ok: false; error: { code: AnalyzeErrorCode; message: string } };

export function analyzeText(input: AnalyzeTextInput): AnalyzeTextOutput {
  const text = (input.text ?? "").replace(/\r\n/g, "\n").trim();
  if (text.length < 40) {
    return {
      ok: false,
      error: { code: "EMPTY_INPUT", message: "분석할 텍스트가 너무 짧습니다. 계약서·견적서 본문을 붙여넣어 주세요." },
    };
  }

  const pages = toPages(text);
  const clauses = segmentClauses(pages);
  const normalized = pages.map((p) => p.text).join("\f");

  if (clauses.length < 2) {
    return {
      ok: false,
      error: {
        code: "PARSE_LOW_CONFIDENCE",
        message:
          "조항을 2개 이상 인식하지 못했습니다. '제1조', '제2조' 형태의 조항 번호가 있는 텍스트 PDF·TXT만 지원합니다. 스캔 이미지·HWP는 정식 버전 범위입니다.",
      },
    };
  }

  const extraction = extractFacts(normalized, input.vendorName ?? null);
  const result = evaluate({
    documentId: `doc_upload_${clauses.length}`,
    documentTitle: input.title ?? "업로드한 문서",
    vendorName: input.vendorName ?? extraction.facts.vendorName ?? "공급사 미확인",
    clauses,
    facts: extraction.facts,
    previous: input.previous ?? null,
    next: input.next ?? null,
    policy: input.policy,
  });

  return {
    ok: true,
    result,
    extraction: {
      confidence: extraction.confidence,
      found: extraction.found,
      missing: extraction.missing,
      clauseCount: clauses.length,
    },
  };
}

export const SUPPORTED_UPLOAD_TYPES = [".txt", ".md", ".pdf"] as const;
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
