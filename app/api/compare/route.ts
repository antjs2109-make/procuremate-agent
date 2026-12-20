import { NextResponse } from "next/server";

import { compareQuotes } from "@/lib/quote/compare";
import { MESSY_CURRENT, MESSY_PREVIOUS, SAMPLE_BUYER, SAMPLE_CURRENT, SAMPLE_PREVIOUS } from "@/lib/quote/samples";
import { DEFAULT_POLICY } from "@/lib/quote/policy";
import { validateCompareRequest } from "@/lib/quote/validate";
import type { CompareErrorCode } from "@/lib/quote/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 256 * 1024;

const STATUS: Record<CompareErrorCode, number> = {
  EMPTY_INPUT: 400,
  INVALID_JSON: 400,
  MISSING_FIELD: 422,
  INVALID_NUMBER: 422,
  CURRENCY_MISMATCH: 422,
  DUPLICATE_LINE: 422,
  NO_LINES: 422,
  TOO_MANY_LINES: 422,
};

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type",
};

/** Simple in-memory rate limit — demo protection, not a production gateway. */
const hits = new Map<string, number[]>();
const LIMIT = 30;
const WINDOW_MS = 60_000;

function overLimit(key: string): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 500) hits.clear();
  return recent.length > LIMIT;
}

function fail(code: CompareErrorCode, message: string, field?: string) {
  return NextResponse.json(
    { ok: false, error: { code, message, ...(field ? { field } : {}) } },
    { status: STATUS[code] ?? 400, headers: CORS },
  );
}

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (overLimit(ip)) {
    return NextResponse.json(
      { ok: false, error: { code: "RATE_LIMIT", message: "Too many requests. Try again in a minute." } },
      { status: 429, headers: CORS },
    );
  }

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) {
    return NextResponse.json(
      { ok: false, error: { code: "PAYLOAD_TOO_LARGE", message: "Request body must be 256 KB or less." } },
      { status: 413, headers: CORS },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("INVALID_JSON", "Send a JSON body with previous and current quote objects, or {\"sample\": true}.");
  }

  const todayISO = new Date().toISOString().slice(0, 10);
  const isSample =
    typeof body === "object" && body !== null && "sample" in body && (body as { sample?: unknown }).sample === true;
  // v2: "sample": true runs the standard sample; { "sample": true, "variant": "messy" } runs the messy one.
  const sampleVariant: "standard" | "messy" =
    isSample && typeof body === "object" && body !== null && (body as { variant?: unknown }).variant === "messy"
      ? "messy"
      : "standard";

  const payload = isSample
    ? sampleVariant === "messy"
      ? { previous: MESSY_PREVIOUS, current: MESSY_CURRENT, policy: DEFAULT_POLICY, buyer: { ...SAMPLE_BUYER, todayISO } }
      : { previous: SAMPLE_PREVIOUS, current: SAMPLE_CURRENT, policy: DEFAULT_POLICY, buyer: { ...SAMPLE_BUYER, todayISO } }
    : body;

  const validated = validateCompareRequest(payload, { todayISO });
  if (!validated.ok) {
    return fail(validated.error.code, validated.error.message, validated.error.field);
  }

  try {
    const result = compareQuotes(validated);
    return NextResponse.json(
      { ok: true, sample: isSample, ...(isSample ? { variant: sampleVariant } : {}), result },
      { headers: { ...CORS, "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("[compare] unexpected", error);
    return NextResponse.json(
      { ok: false, error: { code: "INTERNAL", message: "Comparison failed. Check the quote fields and try again." } },
      { status: 500, headers: CORS },
    );
  }
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      endpoint: "/api/compare",
      method: "POST",
      description:
        "Deterministic comparison of a previous and a current supplier quote. Calculates line-price changes, totals, a same-scope (like-for-like) price effect, commercial-term changes, risk flags and a supplier clarification draft. No LLM is used for numbers.",
      accepts: {
        sample: '{ "sample": true }  (add "variant": "messy" for the messy real-world sample)',
        quotes: {
          previous: "QuoteDocument",
          current: "QuoteDocument",
          policy: "BuyerPolicy (optional — thresholds)",
          buyer: "BuyerProfile (optional — used only for the draft signature and reply date)",
        },
      },
      quoteDocument: {
        quoteId: "string",
        vendor: "string",
        issuedAt: "YYYY-MM-DD",
        currency: "ISO 4217 code, e.g. USD",
        lines: [{ sku: "string (optional)", description: "string", unit: "string", quantity: "number", unitPrice: "number", amount: "number (optional, as stated)" }],
        terms: {
          incoterms: "string (optional)",
          paymentDays: "number | null",
          advancePaymentPct: "number | null",
          earlyPaymentDiscountPct: "number | null",
          lateDeliveryPenaltyPctPerWeek: "number | null",
          lateDeliveryPenaltyCapPct: "number | null",
          warrantyMonths: "number | null",
          priceValidityDays: "number | null",
          leadTimeDays: "number | null",
          minimumOrderQty: "number | null",
          freightIncluded: "boolean | null",
        },
        statedTotal: "number (optional, as stated)",
      },
      errors: Object.keys(STATUS),
      example: `curl -s -X POST http://localhost:3000/api/compare -H 'content-type: application/json' -d '{"sample":true}'`,
    },
    { headers: { ...CORS, "cache-control": "no-store" } },
  );
}
