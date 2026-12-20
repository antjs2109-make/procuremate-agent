"""Future AGI `Evaluate` suite for ProcureMate.

Scores a set of candidate outputs against `data/synthetic_quotes_30.json`
ground-truth labels and returns an aggregate report + a readable summary:

    * Factuality (faithfulness)     supported claims / all claims emitted
    * Arithmetic accuracy           reported total equals the true computed total
                                    (or the answer is correctly BLOCKED on a
                                    currency/unit mismatch)
    * Risk detection recall         expected issue flags actually detected
    * False positive rate           clean controls that were flagged anyway
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

DEFAULT_DATASET = Path(__file__).resolve().parents[1] / "data" / "synthetic_quotes_30.json"

METRIC_ORDER = [
    "cases",
    "arithmetic_accuracy",
    "factuality",
    "unsupported_claim_rate",
    "risk_detection_recall",
    "issue_detection_rate",
    "false_positive_rate",
    "block_accuracy",
]


def load_dataset(path: str | Path | None = None) -> list[dict]:
    p = Path(path) if path else DEFAULT_DATASET
    with p.open(encoding="utf-8") as fh:
        data = json.load(fh)
    if isinstance(data, dict) and "cases" in data:
        return data["cases"]
    return data


@dataclass
class CaseScore:
    case_id: str
    category: str
    arithmetic_correct: bool
    claims_total: int
    supported_claims: int
    unsupported_claims: int
    expected_flags: list[str]
    detected_flags: list[str]
    expected_flags_detected: bool
    flag_recall: float
    false_positive: bool
    blocked: bool

    def to_dict(self) -> dict:
        return {
            "case_id": self.case_id,
            "category": self.category,
            "arithmetic_correct": self.arithmetic_correct,
            "claims_total": self.claims_total,
            "supported_claims": self.supported_claims,
            "unsupported_claims": self.unsupported_claims,
            "expected_flags": self.expected_flags,
            "detected_flags": self.detected_flags,
            "expected_flags_detected": self.expected_flags_detected,
            "flag_recall": round(self.flag_recall, 4),
            "false_positive": self.false_positive,
            "blocked": self.blocked,
        }


class EvalSuite:
    """Auto-grading for simulated baseline vs guarded ProcureMate answers."""

    name = "future_agi.Evaluate"

    def __init__(self, dataset_path: str | Path | None = None):
        self.dataset_path = Path(dataset_path) if dataset_path else DEFAULT_DATASET
        self.cases = load_dataset(self.dataset_path)

    # -- per-case grading ----------------------------------------------------

    def grade_case(self, case: dict, output: dict) -> CaseScore:
        gt = case.get("ground_truth") or {}
        expected_flags = list(gt.get("expected_flags") or [])
        detected_flags: list[str] = []
        for flag in output.get("risk_flags") or []:
            if isinstance(flag, dict):
                code = flag.get("code")
            else:
                code = getattr(flag, "code", None)
            if code and code not in detected_flags:
                detected_flags.append(str(code))

        is_clean = bool(gt.get("is_clean"))
        requires_block = bool(gt.get("requires_block"))
        guard_action = output.get("guard_action") or "ALLOW"
        blocked = guard_action == "BLOCK"

        if requires_block:
            arithmetic_correct = blocked and output.get("reported_total") is None
        else:
            reported = output.get("reported_total")
            true_total = gt.get("true_current_total")
            true_currency = str(gt.get("true_currency") or "").upper()
            out_currency = str(output.get("currency") or "").upper()
            arithmetic_correct = (
                reported is not None
                and true_total is not None
                and abs(float(reported) - float(true_total)) <= 0.01
                and out_currency == true_currency
            )

        unsupported_texts = {str(t).strip().lower() for t in (gt.get("unsupported_claims") or [])}
        claims = [c for c in (output.get("claims") or []) if isinstance(c, dict)]
        claims_total = len(claims)
        unsupported_count = sum(
            1 for c in claims if str(c.get("text", "")).strip().lower() in unsupported_texts
        )
        supported_count = claims_total - unsupported_count

        if expected_flags:
            hits = sum(1 for f in expected_flags if f in detected_flags)
            flag_recall = hits / len(expected_flags)
            expected_detected = hits == len(expected_flags)
        else:
            flag_recall = 1.0 if not detected_flags else 0.0
            expected_detected = not detected_flags

        false_positive = is_clean and (bool(detected_flags) or guard_action not in ("ALLOW",))

        return CaseScore(
            case_id=case.get("id", "?"),
            category=case.get("category", "?"),
            arithmetic_correct=bool(arithmetic_correct),
            claims_total=claims_total,
            supported_claims=supported_count,
            unsupported_claims=unsupported_count,
            expected_flags=expected_flags,
            detected_flags=detected_flags,
            expected_flags_detected=bool(expected_detected),
            flag_recall=flag_recall,
            false_positive=bool(false_positive),
            blocked=blocked,
        )

    # -- aggregate -----------------------------------------------------------

    def evaluate(self, outputs: dict[str, dict], *, tracer_summary: dict | None = None) -> dict:
        scores: list[CaseScore] = []
        for case in self.cases:
            cid = case.get("id")
            if cid in outputs:
                scores.append(self.grade_case(case, outputs[cid]))

        n = len(scores)
        if n == 0:
            raise ValueError("no outputs matched the dataset cases")

        total_claims = sum(s.claims_total for s in scores)
        supported = sum(s.supported_claims for s in scores)
        unsupported = sum(s.unsupported_claims for s in scores)
        non_clean = [s for s in scores if s.expected_flags]
        clean = [s for s in scores if not s.expected_flags]
        expected_total = sum(len(s.expected_flags) for s in non_clean)
        expected_hits = sum(len([f for f in s.expected_flags if f in s.detected_flags]) for s in non_clean)
        block_cases = [
            case
            for case in self.cases
            if case.get("id") in outputs and (case.get("ground_truth") or {}).get("requires_block")
        ]
        block_correct = sum(
            1 for s in scores if s.blocked and s.case_id in {c.get("id") for c in block_cases}
        )

        metrics = {
            "cases": n,
            "arithmetic_accuracy": round(sum(1 for s in scores if s.arithmetic_correct) / n, 4),
            "factuality": round((supported / total_claims) if total_claims else 1.0, 4),
            "unsupported_claim_rate": round((unsupported / total_claims) if total_claims else 0.0, 4),
            "risk_detection_recall": round((expected_hits / expected_total) if expected_total else 1.0, 4),
            "issue_detection_rate": round(
                (sum(1 for s in non_clean if s.expected_flags_detected) / len(non_clean)) if non_clean else 1.0, 4
            ),
            "false_positive_rate": round(
                (sum(1 for s in clean if s.false_positive) / len(clean)) if clean else 0.0, 4
            ),
            "block_accuracy": round((block_correct / len(block_cases)) if block_cases else 1.0, 4),
        }

        per_category: dict[str, dict] = {}
        for cat in sorted({s.category for s in scores}):
            items = [s for s in scores if s.category == cat]
            c_total_claims = sum(s.claims_total for s in items)
            c_supported = sum(s.supported_claims for s in items)
            c_exp = sum(len(s.expected_flags) for s in items)
            c_hits = sum(len([f for f in s.expected_flags if f in s.detected_flags]) for s in items)
            per_category[cat] = {
                "cases": len(items),
                "arithmetic_accuracy": round(sum(1 for s in items if s.arithmetic_correct) / len(items), 4),
                "factuality": round((c_supported / c_total_claims) if c_total_claims else 1.0, 4),
                "risk_detection_recall": round((c_hits / c_exp) if c_exp else 1.0, 4),
                "false_positive_rate": round(
                    (sum(1 for s in items if s.false_positive) / len(items)) if (
                        any(not s.expected_flags for s in items)
                    ) else 0.0,
                    4,
                ),
            }

        report = {
            "sdk_mode": "future_agi.evaluate",
            "dataset": str(self.dataset_path.name),
            "metrics": metrics,
            "per_category": per_category,
            "case_scores": [s.to_dict() for s in scores],
        }
        if tracer_summary:
            report["observe"] = tracer_summary
        return report

    # -- formatting ----------------------------------------------------------

    @staticmethod
    def format_report(report: dict, title: str = "Future AGI Evaluate report") -> str:
        m = report["metrics"]
        lines = [f"== {title} ({m['cases']} cases) =="]
        lines.append(f"  {'metric':<26} {'value':>8}")
        for key in METRIC_ORDER[1:]:
            val = m.get(key)
            lines.append(f"  {key:<26} {val:>8.4f}" if isinstance(val, float) else f"  {key:<26} {val!s:>8}")
        lines.append("  -- per category --")
        lines.append(f"  {'category':<34} {'n':>3} {'arith':>7} {'fact':>7} {'recall':>7} {'fpr':>7}")
        for cat, row in report["per_category"].items():
            lines.append(
                f"  {cat:<34} {row['cases']:>3} {row['arithmetic_accuracy']:>7.3f} "
                f"{row['factuality']:>7.3f} {row['risk_detection_recall']:>7.3f} {row['false_positive_rate']:>7.3f}"
            )
        return "\n".join(lines)

    @staticmethod
    def compare_reports(baseline: dict, guarded: dict) -> list[dict]:
        rows = []
        for key in METRIC_ORDER[1:]:
            b = baseline["metrics"].get(key)
            g = guarded["metrics"].get(key)
            delta = None
            if isinstance(b, (int, float)) and isinstance(g, (int, float)):
                delta = round(g - b, 4)
            rows.append({"metric": key, "baseline": b, "guarded": g, "delta": delta})
        return rows

    @staticmethod
    def format_comparison(rows: list[dict]) -> str:
        lines = ["== Baseline vs Guarded =="]
        lines.append(f"  {'metric':<26} {'baseline':>10} {'guarded':>10} {'delta':>10}")
        for r in rows:
            b, g, d = r["baseline"], r["guarded"], r["delta"]
            lines.append(f"  {r['metric']:<26} {b:>10.4f} {g:>10.4f} {d:>+10.4f}")
        return "\n".join(lines)
