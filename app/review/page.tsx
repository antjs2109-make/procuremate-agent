import type { Metadata } from "next";

import { ReviewWorkbench } from "@/components/ReviewWorkbench";

export const metadata: Metadata = {
  title: "Quote review — ProcureMate Agent",
  description:
    "Compare a previous and a current supplier quote: unit-price changes, same-scope price effect, commercial terms, risk flags, negotiation points and a supplier clarification draft.",
};

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ sample?: string }>;
}) {
  const params = await searchParams;
  return (
    <div className="container review-wrap">
      <div className="review-head">
        <div>
          <p className="eyebrow">Step 1 → 4 · Compare and review</p>
          <h1>Supplier quote review</h1>
          <p>
            Two quotes in, one evidence-backed review out. Every figure is calculated from the documents; every flag
            shows the previous value, the current value and the formula behind it.
          </p>
          <p className="small muted">
            Input is structured JSON — there is no OCR or automatic extraction in this build. A field you provide has
            full confidence; a field the quote does not state (for example warranty or lead time) is reported as
            “not stated” and never guessed.
          </p>
        </div>
        <div className="hash-line">
          <span>math by code</span>
          <span>no LLM arithmetic</span>
          <span>no approval · no email sent</span>
        </div>
      </div>
      <ReviewWorkbench autoSample={params?.sample === "1"} />
    </div>
  );
}
