"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ComparisonView } from "@/components/ComparisonView";
import { formatMoney } from "@/lib/quote/format";
import { MESSY_CURRENT, MESSY_PREVIOUS, SAMPLE_BUYER, SAMPLE_CURRENT, SAMPLE_PREVIOUS } from "@/lib/quote/samples";
import type { ComparisonResult } from "@/lib/quote/types";

type Mode = "sample" | "paste" | "upload";

interface ApiResponse {
  ok: boolean;
  result?: ComparisonResult;
  error?: { code: string; message: string; field?: string };
}

const SAMPLE_JSON = JSON.stringify(
  {
    previous: SAMPLE_PREVIOUS,
    current: SAMPLE_CURRENT,
    buyer: SAMPLE_BUYER,
    note: "Edit the values, then press Compare. policy is optional.",
  },
  null,
  2,
);

export function ReviewWorkbench({ autoSample = false }: { autoSample?: boolean }) {
  const [mode, setMode] = useState<Mode>(autoSample ? "sample" : "sample");
  const [variant, setVariant] = useState<"standard" | "messy">("standard");
  const samplePrev = variant === "messy" ? MESSY_PREVIOUS : SAMPLE_PREVIOUS;
  const sampleCur = variant === "messy" ? MESSY_CURRENT : SAMPLE_CURRENT;
  const [pasted, setPasted] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState<string | null>(null);
  const [result, setResult] = useState<ComparisonResult | null>(null);
  const [error, setError] = useState<{ code: string; message: string; field?: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [runs, setRuns] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const autoRan = useRef(false);

  const compare = useCallback(
    async (payload: unknown, source: Mode) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/compare", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as ApiResponse;
        if (!data.ok || !data.result) {
          setError(data.error ?? { code: "UNKNOWN", message: "The comparison could not be completed." });
          setResult(null);
          return;
        }
        setResult(data.result);
        setRuns((n) => n + 1);
        if (source !== "sample") {
          requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
        }
      } catch {
        setError({ code: "NETWORK", message: "Could not reach the comparison service. Check your connection and try again." });
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const runSample = useCallback(
    () => void compare(variant === "messy" ? { sample: true, variant: "messy" } : { sample: true }, "sample"),
    [compare, variant],
  );

  useEffect(() => {
    if (!autoSample || autoRan.current) return;
    autoRan.current = true;
    runSample();
  }, [autoSample, runSample]);

  const runPaste = () => {
    if (!pasted.trim()) {
      setError({ code: "EMPTY_INPUT", message: "Paste the two quote objects (JSON) before pressing Compare." });
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(pasted);
    } catch (e) {
      setError({
        code: "INVALID_JSON",
        message: `The pasted text is not valid JSON${e instanceof Error ? `: ${e.message}` : ""}.`,
      });
      return;
    }
    void compare(parsed, "paste");
  };

  const readFile = (file: File) => {
    if (!/\.json$/i.test(file.name)) {
      setError({
        code: "UNSUPPORTED_FILE",
        message: "This build reads structured quote data as .json only. PDF and XLSX ingestion is not part of the submission build.",
      });
      setFileName(null);
      setUploaded(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setFileName(file.name);
      setUploaded(String(reader.result ?? ""));
      setError(null);
    };
    reader.onerror = () => setError({ code: "READ_ERROR", message: "The file could not be read." });
    reader.readAsText(file);
  };

  const runUpload = () => {
    if (!uploaded) {
      setError({ code: "EMPTY_INPUT", message: "Choose a quote data file first." });
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(uploaded);
    } catch {
      setError({ code: "INVALID_JSON", message: "The file does not contain valid JSON quote data." });
      return;
    }
    void compare(parsed, "upload");
  };

  return (
    <div className="workbench">
      <aside className="card input-card">
        <div className="card__head">
          <div>
            <div className="card__title">1 · Add your quotes</div>
            <div className="card__sub">Previous document and current document, same currency</div>
          </div>
        </div>
        <div className="card__body">
          <div className="tabs" role="tablist" aria-label="Input method">
            <button
              role="tab"
              aria-selected={mode === "sample"}
              className="tab"
              data-active={mode === "sample"}
              onClick={() => setMode("sample")}
              type="button"
            >
              Sample quotes
            </button>
            <button
              role="tab"
              aria-selected={mode === "paste"}
              className="tab"
              data-active={mode === "paste"}
              onClick={() => setMode("paste")}
              type="button"
            >
              Paste JSON
            </button>
            <button
              role="tab"
              aria-selected={mode === "upload"}
              className="tab"
              data-active={mode === "upload"}
              onClick={() => setMode("upload")}
              type="button"
            >
              Upload file
            </button>
          </div>

          {mode === "sample" && (
            <div>
              <div className="form-actions" style={{ marginBottom: 12 }}>
                <button
                  className={variant === "standard" ? "btn btn--primary btn--sm" : "btn btn--sm"}
                  aria-pressed={variant === "standard"}
                  onClick={() => setVariant("standard")}
                  type="button"
                >
                  Standard sample
                </button>
                <button
                  className={variant === "messy" ? "btn btn--primary btn--sm" : "btn btn--sm"}
                  aria-pressed={variant === "messy"}
                  onClick={() => setVariant("messy")}
                  type="button"
                >
                  Messy real-world sample
                </button>
              </div>
              <p className="small muted" style={{ marginBottom: 12 }}>
                {variant === "messy"
                  ? "Re-typed from a supplier email: no SKU on two lines, a VAT 10% line added, one stated amount does not match quantity × price, and most terms, the validity date and the stated total are missing. Missing fields are reported as not stated — never guessed. Synthetic data; safe to share."
                  : "A repeat order for assembly tools. The revised quote’s total is lower, but prices and commercial terms moved the wrong way. Synthetic data; safe to share."}
              </p>
              <div className="evidence" style={{ marginBottom: 12 }}>
                <div className="evidence__row">
                  <span>Previous</span>
                  <b>
                    {samplePrev.quoteId} · {samplePrev.lines.length} lines ·{" "}
                    {formatMoney(
                      samplePrev.lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0),
                      samplePrev.currency,
                    )}
                  </b>
                </div>
                <div className="evidence__row">
                  <span>Current</span>
                  <b>
                    {sampleCur.quoteId} · {sampleCur.lines.length} lines ·{" "}
                    {formatMoney(
                      sampleCur.lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0),
                      sampleCur.currency,
                    )}
                  </b>
                </div>
                <div className="evidence__row">
                  <span>Vendor</span>
                  <b>{sampleCur.vendor}</b>
                </div>
              </div>
              <div className="form-actions">
                <button className="btn btn--primary" onClick={runSample} disabled={loading} type="button">
                  {loading ? "Comparing…" : runs > 0 ? "Run again" : "Compare sample quotes"}
                </button>
              </div>
              {runs > 1 && result && (
                <p className="small muted" style={{ marginTop: 10 }}>
                  Run {runs}: same fingerprint{" "}
                  <span className="mono">{result.meta.determinismHash}</span> — the numbers did not change.
                </p>
              )}
            </div>
          )}

          {mode === "paste" && (
            <div>
              <label className="field-label" htmlFor="quote-json">
                Quote data (JSON)
              </label>
              <textarea
                id="quote-json"
                className="textarea"
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                placeholder={'{ "previous": { … }, "current": { … } }'}
                spellCheck={false}
              />
              <div className="form-actions">
                <button className="btn btn--primary" onClick={runPaste} disabled={loading} type="button">
                  {loading ? "Comparing…" : "Compare pasted quotes"}
                </button>
                <button className="btn btn--sm" onClick={() => setPasted(SAMPLE_JSON)} type="button">
                  Load sample JSON
                </button>
              </div>
            </div>
          )}

          {mode === "upload" && (
            <div>
              <div
                className="dropzone"
                onDragOver={(e) => {
                  e.preventDefault();
                  e.currentTarget.dataset.over = "true";
                }}
                onDragLeave={(e) => {
                  delete e.currentTarget.dataset.over;
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  delete e.currentTarget.dataset.over;
                  const file = e.dataTransfer.files?.[0];
                  if (file) readFile(file);
                }}
              >
                <strong>Drop a .json quote file</strong>
                or choose a file below
              </div>
              <input
                ref={fileInput}
                type="file"
                accept=".json,application/json"
                style={{ display: "none" }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) readFile(file);
                }}
              />
              <div className="form-actions">
                <button className="btn" onClick={() => fileInput.current?.click()} type="button">
                  Choose file
                </button>
                <button className="btn btn--primary" onClick={runUpload} disabled={loading || !uploaded} type="button">
                  {loading ? "Comparing…" : "Compare file"}
                </button>
              </div>
              {fileName && <div className="file-name">{fileName}</div>}
            </div>
          )}

          {error && (
            <div className="error-box" role="alert">
              {error.message}
              <code>{error.field ? `${error.code} · ${error.field}` : error.code}</code>
            </div>
          )}

          <div className="input-note">
            <b>Supported input:</b> structured quote data (JSON) with line items and commercial terms. No OCR for scanned
            documents, and no currency conversion. Every review is calculated from the values you provide — nothing is
            purchased, approved or sent.
          </div>
        </div>
      </aside>

      <div ref={resultRef}>
        {result ? (
          <ComparisonView result={result} />
        ) : (
          <div className="empty-state">
            <h3>{loading ? "Comparing the two quotes…" : "2 · Review the evidence"}</h3>
            {loading ? (
              <p>Calculating every line, total and term difference. No numbers are estimated.</p>
            ) : (
              <>
                <p>
                  Press <b>Compare</b> to see unit-price changes, the same-scope price effect, commercial-term changes,
                  risk flags, negotiation points and a supplier draft.
                </p>
                <p className="small" style={{ marginTop: 10 }}>
                  The sample pair is ready — no upload needed.
                </p>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
