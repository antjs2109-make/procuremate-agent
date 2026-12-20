#!/usr/bin/env node
/**
 * Smoke test for the ProcureMate comparison API and the public pages.
 *
 * Start the app first (npm run dev, or npm run build && npm run start), then:
 *   npm run smoke
 *   BASE_URL=http://127.0.0.1:3000 npm run smoke
 */

const BASE = (process.env.BASE_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

async function json(path, init) {
  const res = await fetch(`${BASE}${path}`, init);
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

const post = (payload) =>
  json("/api/compare", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });

async function main() {
  // 1. schema
  const schema = await json("/api/compare");
  check("GET /api/compare returns the schema", schema.status === 200 && schema.body?.endpoint === "/api/compare");

  // 2. sample comparison
  const first = await post({ sample: true });
  const result = first.body?.result;
  check("POST sample returns 200", first.status === 200 && first.body?.ok === true);
  check(
    "sample totals are calculated from the line items",
    result?.totals?.previousSubtotal === 19872 && result?.totals?.currentSubtotal === 19590,
    `${result?.totals?.previousSubtotal} → ${result?.totals?.currentSubtotal}`,
  );
  check(
    "same-scope price effect is separated from the headline",
    result?.totals?.likeForLikeDelta === 900 && result?.totals?.scopeDelta === -1182,
    `${result?.totals?.likeForLikeDelta} / ${result?.totals?.scopeDelta}`,
  );
  check(
    "flags are raised with the expected severity counts",
    result?.summary?.high === 9 && result?.summary?.medium === 4 && result?.summary?.low === 2 && result?.summary?.info === 1,
    `${result?.summary?.high}H ${result?.summary?.medium}M ${result?.summary?.low}L ${result?.summary?.info}I`,
  );
  check("supplier arithmetic error is flagged", result?.flags?.some((f) => f.code === "LINE_ARITHMETIC_MISMATCH"));
  check("draft is labelled as unsent", /No message has been sent/.test(result?.emailDraft?.body ?? ""));

  // 3. determinism
  const second = await post({ sample: true });
  check(
    "two identical requests produce the same fingerprint",
    first.body?.result?.meta?.determinismHash === second.body?.result?.meta?.determinismHash,
    first.body?.result?.meta?.determinismHash,
  );

  // 4. validation errors
  const noLines = await post({
    previous: { quoteId: "A", vendor: "V", issuedAt: "2026-01-01", currency: "USD", lines: [], terms: {} },
    current: { quoteId: "B", vendor: "V", issuedAt: "2026-02-01", currency: "USD", lines: [], terms: {} },
  });
  check("empty quote lines return NO_LINES / 422", noLines.status === 422 && noLines.body?.error?.code === "NO_LINES");

  const mismatch = await post({
    previous: {
      quoteId: "A",
      vendor: "V",
      issuedAt: "2026-01-01",
      currency: "USD",
      lines: [{ description: "x", unit: "ea", quantity: 1, unitPrice: 1 }],
      terms: {},
    },
    current: {
      quoteId: "B",
      vendor: "V",
      issuedAt: "2026-02-01",
      currency: "EUR",
      lines: [{ description: "x", unit: "ea", quantity: 1, unitPrice: 2 }],
      terms: {},
    },
  });
  check(
    "currency mismatch is refused instead of converted",
    mismatch.status === 422 && mismatch.body?.error?.code === "CURRENCY_MISMATCH",
  );

  const badJson = await fetch(`${BASE}/api/compare`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "not json",
  });
  const badBody = await badJson.json().catch(() => null);
  check("invalid JSON returns INVALID_JSON / 400", badJson.status === 400 && badBody?.error?.code === "INVALID_JSON");

  // 5. pages
  for (const path of ["/", "/review", "/review?sample=1", "/agent"]) {
    const res = await fetch(`${BASE}${path}`);
    const html = await res.text();
    check(`page ${path} renders`, res.status === 200 && html.includes("ProcureMate"), `${html.length} bytes`);
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("smoke test failed to run:", error);
  process.exitCode = 1;
});
