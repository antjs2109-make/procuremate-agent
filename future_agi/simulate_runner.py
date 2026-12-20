"""Future AGI `Simulate` runner for ProcureMate.

Runs the 30-case synthetic B2B quote dataset through two pipelines and compares
the scores before and after the Guard layer:

    baseline : deterministic "naive LLM" answer that trusts the supplier's stated
               totals/claims and never checks hidden fees or unit basis
    guarded  : the same answer passed through future_agi.Guard (blocks currency/
               unit mismatch, corrects arithmetic/tax totals, drops unsupported
               claims, surfaces hidden fees/MOQ/contract risks)

Usage:
    python -m future_agi.simulate_runner --limit 6 --cache
    python -m future_agi.simulate_runner --json
    python -m future_agi.simulate_runner --limit 6 --cache --cache-path /tmp/sim.json

Notes
-----
* Works offline and deterministically. `ENABLE_FUTURE_AGI` stays false by default;
  when it is true and the Future AGI SDK is installed, the runner records the same
  traces and can hand them to the SDK — otherwise it stays in offline mode.
* `--limit 6` is the smoke mode: one case per issue category (6 categories).
* `--cache` persists per-case baseline/guarded results to a local JSON cache so
  repeated runs do not re-spend free-tier quota.
"""

from __future__ import annotations

import argparse
import copy
import json
import sys
from pathlib import Path
from typing import Any

try:
    from . import load_sdk, sdk_status
    from .config import FutureAgiConfig
    from .eval_suite import EvalSuite, load_dataset
    from .guard_wrapper import Guard
    from .observe_tracer import ObserveTracer
except ImportError:  # pragma: no cover - direct script execution (`python future_agi/simulate_runner.py`)
    if __package__ not in (None, ""):
        raise
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from future_agi import load_sdk, sdk_status
    from future_agi.config import FutureAgiConfig
    from future_agi.eval_suite import EvalSuite, load_dataset
    from future_agi.guard_wrapper import Guard
    from future_agi.observe_tracer import ObserveTracer

PIPELINE_VERSION = "future_agi-procuremate-adapter-v1"

CATEGORY_ORDER = [
    "clean_control",
    "arithmetic_mismatch",
    "tax_discount_error",
    "unsupported_claim_hallucination",
    "currency_unit_confusion",
    "hidden_fee_risk_omission",
]


# ---------------------------------------------------------------------------
# Baseline (unguarded) deterministic responder
# ---------------------------------------------------------------------------

def build_grounded_claims(current_quote: dict) -> list[dict]:
    """Claims that ARE grounded in the quote's structured terms."""
    terms = current_quote.get("terms") or {}
    claims: list[dict] = []
    if terms.get("warrantyMonths") is not None:
        n = terms["warrantyMonths"]
        claims.append({"type": "warranty_months", "value": n, "text": f"Includes a {n}-month warranty."})
    if terms.get("leadTimeDays") is not None:
        n = terms["leadTimeDays"]
        claims.append({"type": "lead_time_days", "value": n, "text": f"Lead time is {n} days."})
    if terms.get("freightIncluded") is True:
        claims.append({"type": "freight_included", "text": "Freight is included in the quoted price."})
    if terms.get("advancePaymentPct") == 0:
        claims.append({"type": "advance_payment_zero", "value": 0, "text": "No advance payment is required."})
    return claims


class BaselineResponder:
    """Deterministic stand-in for an unguarded LLM answer.

    It echoes the supplier's stated total, repeats whatever the quote terms say
    (plus any claims the vague notes induce), and raises no risk flags.
    """

    def respond(self, case: dict) -> dict:
        current = case.get("current_quote") or {}
        previous = case.get("previous_quote") or {}
        lines = []
        for line in current.get("lines") or []:
            item = {
                "sku": line.get("sku"),
                "description": line.get("description"),
                "unit": line.get("unit"),
                "quantity": line.get("quantity"),
                "unitPrice": line.get("unitPrice"),
                "amount": line.get("amount"),
            }
            for extra_key in ("currency", "pricing_basis", "unit_factor"):
                if extra_key in line:
                    item[extra_key] = line[extra_key]
            lines.append(item)

        stated_total = current.get("statedTotal")
        if stated_total is None:
            stated_total = sum(float(l.get("amount") or 0) for l in lines)
        prev_total = previous.get("statedTotal")
        if prev_total is None:
            prev_total = sum(
                float(l.get("amount") or (float(l.get("quantity", 0)) * float(l.get("unitPrice", 0))))
                for l in (previous.get("lines") or [])
            )
        change_pct = round((float(stated_total) - float(prev_total)) / float(prev_total) * 100, 2) if prev_total else None

        claims = build_grounded_claims(current)
        for induced in (case.get("simulation") or {}).get("induced_claims") or []:
            claim = {"type": induced.get("type"), "text": induced.get("text")}
            if "value" in induced:
                claim["value"] = induced["value"]
            claims.append(claim)

        return {
            "case_id": case.get("id"),
            "vendor": current.get("vendor"),
            "currency": current.get("currency"),
            "reported_total": round(float(stated_total), 2),
            "previous_total": round(float(prev_total), 2),
            "change_pct": change_pct,
            "line_items": lines,
            "claims": claims,
            "risk_flags": [],
            "summary": (
                f"{current.get('vendor')} current quote: {stated_total:,.2f} {current.get('currency')} "
                f"({change_pct:+.2f}% vs previous)." if change_pct is not None else
                f"{current.get('vendor')} current quote: {stated_total:,.2f} {current.get('currency')}."
            ),
        }

    __call__ = respond


# ---------------------------------------------------------------------------
# Runner
# ---------------------------------------------------------------------------

def _round_robin_cases(cases: list[dict]) -> list[dict]:
    """One case per category first (smoke order), then the remaining cases."""
    buckets: dict[str, list[dict]] = {cat: [] for cat in CATEGORY_ORDER}
    other: list[dict] = []
    for case in cases:
        cat = case.get("category")
        if cat in buckets:
            buckets[cat].append(case)
        else:
            other.append(case)
    ordered: list[dict] = []
    round_idx = 0
    while True:
        added = False
        for cat in CATEGORY_ORDER:
            if round_idx < len(buckets[cat]):
                ordered.append(buckets[cat][round_idx])
                added = True
        if not added:
            break
        round_idx += 1
    ordered.extend(other)
    return ordered


class SimulateRunner:
    """Batch simulation over synthetic_quotes_30.json with baseline vs guard comparison."""

    name = "future_agi.Simulate"

    def __init__(
        self,
        dataset_path: str | Path | None = None,
        *,
        config: FutureAgiConfig | None = None,
        guard: Guard | None = None,
        tracer: ObserveTracer | None = None,
    ):
        self.config = config or FutureAgiConfig.from_env()
        self.dataset_path = Path(dataset_path) if dataset_path else self.config.dataset_path
        self.cases = load_dataset(self.dataset_path)
        self.guard = guard or Guard()
        self.tracer = tracer or ObserveTracer()
        self.responder = BaselineResponder()
        self.evaluator = EvalSuite(self.dataset_path)

    # -- selection -----------------------------------------------------------

    def select_cases(self, limit: int | None = None) -> list[dict]:
        ordered = _round_robin_cases(self.cases)
        if limit is None:
            return ordered
        if limit <= 0:
            raise ValueError("--limit must be a positive integer")
        return ordered[:limit]

    # -- cache ---------------------------------------------------------------

    def _default_cache_path(self) -> Path:
        return self.config.cache_dir / "simulate_cache.json"

    @staticmethod
    def _load_cache(path: Path) -> dict:
        if path.exists():
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                if data.get("version") == PIPELINE_VERSION:
                    return data
            except Exception:  # noqa: BLE001 - a corrupt cache is treated as empty
                pass
        return {"version": PIPELINE_VERSION, "entries": {}}

    @staticmethod
    def _save_cache(path: Path, data: dict) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")

    # -- per-case pipelines --------------------------------------------------

    def _baseline_output(self, case: dict) -> dict:
        return self.responder.respond(case)

    def _guarded_from_baseline(self, case: dict, baseline_output: dict) -> tuple[dict, dict]:
        source = {
            "previous_quote": case.get("previous_quote") or {},
            "current_quote": case.get("current_quote") or {},
        }
        guarded_output, guard_result = self.guard.wrap(baseline_output, source)
        return guarded_output, guard_result.to_dict()

    # -- main entry ----------------------------------------------------------

    def run(self, *, limit: int | None = None, use_cache: bool = False, cache_path: str | Path | None = None) -> dict:
        selected = self.select_cases(limit)
        cache_file = Path(cache_path) if cache_path else self._default_cache_path()
        cache_data = self._load_cache(cache_file) if use_cache else {"version": PIPELINE_VERSION, "entries": {}}
        entries: dict = cache_data.setdefault("entries", {})

        baseline_outputs: dict[str, dict] = {}
        guarded_outputs: dict[str, dict] = {}
        cache_hits = 0
        cache_misses = 0
        executed_ids: list[str] = []
        cached_ids: list[str] = []

        for case in selected:
            cid = case["id"]
            prompt_text = json.dumps(
                {"previous_quote": case.get("previous_quote"), "current_quote": case.get("current_quote")},
                ensure_ascii=False,
            )
            entry = entries.get(cid) if use_cache else None
            if entry and entry.get("version", PIPELINE_VERSION) == PIPELINE_VERSION:
                baseline_outputs[cid] = copy.deepcopy(entry["baseline"])
                guarded_outputs[cid] = copy.deepcopy(entry["guarded"])
                cache_hits += 1
                cached_ids.append(cid)
                continue

            cache_misses += 1
            executed_ids.append(cid)

            baseline_out, _ = self.tracer.trace(
                cid, "baseline", self._baseline_output, case, prompt_text=prompt_text
            )
            guarded_out, _ = self.tracer.trace(
                cid,
                "guarded",
                lambda c=case, b=baseline_out: self._guarded_from_baseline(c, b)[0],
                prompt_text=prompt_text,
            )
            baseline_outputs[cid] = baseline_out
            guarded_outputs[cid] = guarded_out

            if use_cache:
                entries[cid] = {
                    "version": PIPELINE_VERSION,
                    "baseline": baseline_out,
                    "guarded": guarded_out,
                }

        if use_cache:
            self._save_cache(cache_file, cache_data)

        tracer_summary = self.tracer.summary()
        baseline_report = self.evaluator.evaluate(baseline_outputs, tracer_summary=None)
        guarded_report = self.evaluator.evaluate(guarded_outputs, tracer_summary=tracer_summary)
        comparison = self.evaluator.compare_reports(baseline_report, guarded_report)

        result = {
            "runner": self.name,
            "pipeline_version": PIPELINE_VERSION,
            "sdk": sdk_status(),
            "sdk_module_loaded": load_sdk() is not None,
            "dataset": {
                "path": str(self.dataset_path),
                "cases_in_dataset": len(self.cases),
                "selected_cases": len(selected),
                "limit": limit,
                "smoke_mode": limit is not None and limit <= len(CATEGORY_ORDER),
                "case_ids": [c["id"] for c in selected],
                "categories": sorted({c.get("category") for c in selected}),
            },
            "cache": {
                "enabled": bool(use_cache),
                "path": str(cache_file),
                "hits": cache_hits,
                "misses": cache_misses,
                "executed_case_ids": executed_ids,
                "cached_case_ids": cached_ids,
            },
            "observe": tracer_summary,
            "baseline": baseline_report,
            "guarded": guarded_report,
            "comparison": comparison,
        }
        result["report_text"] = self.format_text(result)
        return result

    # -- text output ---------------------------------------------------------

    def format_text(self, result: dict) -> str:
        ds = result["dataset"]
        cache = result["cache"]
        lines = [
            "== Future AGI Simulate — ProcureMate Agent ==",
            f"  pipeline : {result['pipeline_version']}",
            f"  sdk mode : {result['sdk']['mode']} (ENABLE_FUTURE_AGI={result['sdk']['enabled']}, "
            f"sdk_installed={result['sdk']['sdk_installed']})",
            f"  dataset  : {Path(ds['path']).name} — selected {ds['selected_cases']}/{ds['cases_in_dataset']} "
            f"(limit={ds['limit']}, smoke={ds['smoke_mode']})",
            f"  cases    : {', '.join(ds['case_ids'])}",
            f"  cache    : enabled={cache['enabled']} hits={cache['hits']} misses={cache['misses']}",
            "",
            EvalSuite.format_report(result["baseline"], "Baseline (no Guard)"),
            "",
            EvalSuite.format_report(result["guarded"], "Guarded (Future AGI Guard)"),
            "",
            EvalSuite.format_comparison(result["comparison"]),
            "",
            "== Future AGI Observe ==",
            f"  calls={result['observe']['total_calls']} guard_triggers={result['observe']['guard_triggers']} "
            f"guard_trigger_rate={result['observe']['guard_trigger_rate']:.2%} "
            f"avg_latency_ms={result['observe']['avg_latency_ms']:.3f} total_tokens={result['observe']['total_tokens']}",
        ]
        return "\n".join(lines)


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m future_agi.simulate_runner",
        description="Run the Future AGI Simulate batch (baseline vs Guard) on data/synthetic_quotes_30.json",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Number of cases to run. --limit 6 is the smoke mode (one case per issue category).",
    )
    parser.add_argument("--cache", action="store_true", help="Use the local per-case result cache (JSON).")
    parser.add_argument("--cache-path", default=None, help="Override the cache file path.")
    parser.add_argument("--dataset", default=None, help="Override the dataset JSON path.")
    parser.add_argument("--json", action="store_true", help="Print the full result as JSON.")
    parser.add_argument("--trace-export", default=None, help="Write Observe traces as JSONL to this path.")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_arg_parser().parse_args(argv)
    runner = SimulateRunner(dataset_path=args.dataset)
    result = runner.run(limit=args.limit, use_cache=args.cache, cache_path=args.cache_path)
    if args.trace_export:
        runner.tracer.export_jsonl(args.trace_export)
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(result["report_text"])
    return 0


if __name__ == "__main__":  # pragma: no cover - CLI entry
    sys.exit(main())
