/**
 * 개인정보 마스킹 — 사업자등록번호·계좌번호·휴대폰·이메일·주민등록번호.
 *
 * 원칙
 *  - 원문은 저장·표시용으로 유지하고, 화면에서 "마스킹 후"를 토글해 보여준다.
 *  - 외부 LLM에 전달하는 텍스트는 마스킹본만 쓴다(toLlmPayload).
 *  - 마스킹은 길이를 유지하는 방식(문자 치환)이라 원문 위치(좌표)가 흐트러지지 않는다.
 */

export type PiiType = "RRN" | "BIZ" | "ACCOUNT" | "PHONE" | "EMAIL";

export interface MaskSpan {
  type: PiiType;
  label: string;
  start: number;
  end: number;
  original: string;
  masked: string;
}

export interface MaskResult {
  text: string;
  spans: MaskSpan[];
  counts: Record<PiiType, number>;
  total: number;
}

interface Pattern {
  type: PiiType;
  label: string;
  regex: RegExp;
  keep: number;
}

/** 우선순위 순서대로 검사한다(앞의 것이 이기면 뒤의 것은 겹치는 부분을 비켜간다). */
const PATTERNS: Pattern[] = [
  { type: "RRN", label: "주민등록번호", regex: /\b\d{6}[-\s]?[1-4]\d{6}\b/g, keep: 3 },
  { type: "BIZ", label: "사업자등록번호", regex: /\b\d{3}-\d{2}-\d{5}\b/g, keep: 3 },
  // 휴대폰(010-1234-5678)도 계좌번호 형식(3-4-4)과 겹치므로 휴대폰을 먼저 본다.
  { type: "PHONE", label: "휴대폰번호", regex: /\b01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, keep: 3 },
  { type: "ACCOUNT", label: "계좌번호", regex: /\b\d{2,3}-\d{2,6}-\d{2,7}\b/g, keep: 3 },
  { type: "EMAIL", label: "이메일", regex: /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, keep: 2 },
];

function maskToken(token: string, keep: number, type: PiiType): string {
  if (type === "EMAIL") {
    const [local, domain] = token.split("@");
    const domainHead = (domain ?? "").split(/[.\-]/)[0] ?? "";
    return `${local.slice(0, Math.min(2, local.length))}***@${domainHead.slice(0, 2)}***`;
  }
  let visible = 0;
  let out = "";
  for (const ch of token) {
    if (/[0-9]/.test(ch)) {
      if (visible < keep) {
        out += ch;
        visible += 1;
      } else {
        out += "*";
      }
    } else {
      out += ch; // 하이픈 등 구분자는 유지해 형태를 알아볼 수 있게 한다.
    }
  }
  return out;
}

export function maskPII(input: string): MaskResult {
  const taken: MaskSpan[] = [];

  for (const pattern of PATTERNS) {
    const re = new RegExp(pattern.regex.source, pattern.regex.flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const start = m.index;
      const end = m.index + m[0].length;
      const overlaps = taken.some((s) => start < s.end && end > s.start);
      if (overlaps) continue;
      taken.push({
        type: pattern.type,
        label: pattern.label,
        start,
        end,
        original: m[0],
        masked: maskToken(m[0], pattern.keep, pattern.type),
      });
    }
  }

  taken.sort((a, b) => a.start - b.start);

  let out = "";
  let cursor = 0;
  for (const span of taken) {
    out += input.slice(cursor, span.start) + span.masked;
    cursor = span.end;
  }
  out += input.slice(cursor);

  const counts: Record<PiiType, number> = { RRN: 0, BIZ: 0, ACCOUNT: 0, PHONE: 0, EMAIL: 0 };
  for (const span of taken) counts[span.type] += 1;

  return { text: out, spans: taken, counts, total: taken.length };
}

/** 마스킹된 문장에서 원문 위치를 되짚을 수 있도록 조각을 반환한다(하이라이트용). */
export interface MaskSegment {
  kind: "text" | "pii";
  value: string;
  type?: PiiType;
  label?: string;
}

export function maskSegments(input: string): MaskSegment[] {
  const { spans } = maskPII(input);
  const segments: MaskSegment[] = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start > cursor) segments.push({ kind: "text", value: input.slice(cursor, span.start) });
    segments.push({ kind: "pii", value: span.masked, type: span.type, label: span.label });
    cursor = span.end;
  }
  if (cursor < input.length) segments.push({ kind: "text", value: input.slice(cursor) });
  return segments;
}

/** 외부 LLM에 보낼 텍스트 — 마스킹본만 나간다. */
export function toLlmPayload(input: string): string {
  return maskPII(input).text;
}
