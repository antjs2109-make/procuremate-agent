/**
 * Supplier clarification draft.
 *
 * The draft quotes only values that the comparison actually calculated: each
 * item below is linked to a flag whose evidence came from the two documents.
 * Nothing is sent by the application — the text is meant to be reviewed and
 * copied by the buyer.
 */

import { addDaysISO, formatDate, formatMoney, formatPct, formatSignedMoney } from "./format";
import type {
  BuyerProfile,
  ComparisonTotals,
  EmailDraft,
  QuoteDocument,
  RiskFlag,
} from "./types";

const SKIP_IN_EMAIL = new Set([
  "HEADLINE_TOTAL_MISLEADING",
  "QUANTITY_CHANGED",
  "VENDOR_CHANGED",
]);

function supplierRequest(flag: RiskFlag): string | null {
  const e = flag.evidence;
  const ref = e.ref.replace(/^Line \d+ · /, "");
  switch (flag.code) {
    case "UNIT_PRICE_INCREASE":
      return `Could you confirm what changed in the cost of ${ref} and whether the previous price of ${e.previousValue} can be held for this repeat order?`;
    case "LIKE_FOR_LIKE_INCREASE":
      return "Could you provide a per-line cost breakdown for the unchanged scope and confirm whether the overall increase can be limited?";
    case "NEW_LINE_ITEM":
      return `Could you itemize the ${e.currentValue ?? ""} charge and confirm whether it applies once or on every shipment?`;
    case "LINE_REMOVED":
      return "Could you confirm that the removed item is no longer required and that its cost has not been redistributed into other lines?";
    case "LINE_ARITHMETIC_MISMATCH":
      return `The extended amount for ${ref} appears to differ from quantity × unit price (${e.formula ?? ""}). Could you correct it and reissue the quote?`;
    case "STATED_TOTAL_MISMATCH":
      return "Could you reissue the quote with a total that matches its own line items?";
    case "ADVANCE_PAYMENT_REQUIRED":
      return "Could you remove the advance payment, or replace it with payment against shipping documents?";
    case "LATE_PENALTY_WEAKENED":
      return e.previousValue && e.currentValue
        ? `Could you restore the late-delivery penalty from ${e.currentValue} to ${e.previousValue}?`
        : "Could you confirm the late-delivery penalty in writing?";
    case "PENALTY_CAP_REDUCED":
      return `Could you keep the penalty cap at ${e.previousValue ?? "the previous level"}?`;
    case "WARRANTY_SHORTENED":
      return `Could you confirm the warranty at ${e.previousValue ?? "the previous term"}?`;
    case "PRICE_VALIDITY_SHORTENED":
      return "Could you extend the price validity so that our approval and purchase-order cycle can complete at these prices?";
    case "FREIGHT_NOT_INCLUDED":
      return "Could you include freight in the quoted price as before, or state a fixed freight amount on the quote?";
    case "EARLY_PAYMENT_DISCOUNT_REMOVED":
      return "Could you confirm whether the early-payment discount still applies?";
    case "LEAD_TIME_EXTENDED":
      return "Could you confirm the delivery date in writing, together with the late-delivery terms?";
    case "INCOTERMS_CHANGED":
      return "Could you confirm the Incoterm in writing and which party pays carriage, insurance and import duties?";
    case "TERMS_NOT_STATED":
      return "Could you state the outstanding commercial terms on the quote?";
    default:
      return null;
  }
}

export interface EmailInput {
  previous: QuoteDocument;
  current: QuoteDocument;
  totals: ComparisonTotals;
  flags: RiskFlag[];
  buyer: BuyerProfile;
}

export function buildEmailDraft(input: EmailInput): EmailDraft {
  const { previous, current, totals, flags, buyer } = input;
  const currency = current.currency;
  const money = (n: number) => formatMoney(n, currency);
  const replyBy = addDaysISO(buyer.todayISO, buyer.replyDays ?? 7);

  const cited = flags
    .filter((f) => !SKIP_IN_EMAIL.has(f.code) && supplierRequest(f) !== null)
    .slice(0, 8);

  const lines: string[] = [];
  lines.push(`Hello${current.contactName ? ` ${current.contactName}` : ""},`);
  lines.push("");
  lines.push(
    `Thank you for quote ${current.quoteId} dated ${formatDate(current.issuedAt)}. We compared it with your previous quote ` +
      `${previous.quoteId} dated ${formatDate(previous.issuedAt)}, line by line, using the values shown in both documents.`,
  );
  lines.push("");
  lines.push(
    `The quoted total is ${money(totals.currentSubtotal)}, ${formatSignedMoney(totals.delta, currency)} ` +
      `(${formatPct(totals.changePct)}) against the previous quote. ` +
      (totals.delta < 0 && totals.likeForLikeDelta > 0
        ? `On the unchanged scope, however, the same items cost ${formatSignedMoney(totals.likeForLikeDelta, currency)} more; the lower total reflects fewer items rather than lower prices.`
        : `On the unchanged scope the change is ${formatSignedMoney(totals.likeForLikeDelta, currency)} (${formatPct(totals.likeForLikeChangePct)}).`),
  );
  lines.push("");
  lines.push("Before we can release a purchase order, could you confirm the following:");
  lines.push("");

  cited.forEach((flag, index) => {
    lines.push(`${index + 1}. ${flag.title}`);
    const prev = flag.evidence.previousValue;
    const cur = flag.evidence.currentValue;
    if (prev && cur) {
      lines.push(`   Previous: ${prev}  ·  Current: ${cur}`);
    } else if (cur) {
      lines.push(`   Current: ${cur}`);
    } else if (prev) {
      lines.push(`   Previous: ${prev}`);
    }
    const request = supplierRequest(flag);
    if (request) lines.push(`   ${request}`);
    lines.push("");
  });

  if (cited.length === 0) {
    lines.push("No item in the comparison exceeded our review thresholds; this message is only to confirm the quote as issued.");
    lines.push("");
  }

  lines.push(
    `Could you reply by ${formatDate(replyBy)}? If any item needs a different schedule, please let us know and we will adjust.`,
  );
  lines.push("");
  lines.push("Best regards,");
  lines.push("");
  lines.push(buyer.senderName);
  if (buyer.senderTitle) lines.push(buyer.senderTitle);
  lines.push(buyer.company);
  if (buyer.contactEmail) lines.push(buyer.contactEmail);
  lines.push("");
  lines.push("---");
  lines.push(
    `Draft prepared from the calculated comparison of ${previous.quoteId} and ${current.quoteId}. ` +
      `No message has been sent and no purchase order has been approved.`,
  );

  return {
    subject: `Quote ${current.quoteId} — clarification before purchase order (${current.vendor})`,
    body: lines.join("\n"),
    citedFlags: cited.map((f) => f.code),
    replyBy,
  };
}
