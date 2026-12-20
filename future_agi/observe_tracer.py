"""Future AGI `Observe` tracer for ProcureMate adapter calls.

Records one trace per call (baseline or guarded):
    latency (ms), estimated prompt / completion tokens, guard trigger and the
    guard violation codes. Produces an aggregate summary and can export JSONL
    for a Future AGI Observe workspace or a local artifact.
"""

from __future__ import annotations

import json
import math
import time
import uuid
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable


def estimate_tokens(text: str | None) -> int:
    """Cheap, deterministic token estimate (~4 chars / token)."""
    if not text:
        return 0
    return max(1, math.ceil(len(str(text)) / 4))


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


@dataclass
class TraceRecord:
    trace_id: str
    case_id: str
    stage: str  # "baseline" | "guarded"
    started_at: str
    latency_ms: float
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    guard_triggered: bool = False
    guard_action: str | None = None
    violation_codes: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)


class ObserveTracer:
    """Collects latency / token / guard-trigger traces for the adapter."""

    name = "future_agi.Observe"

    def __init__(self, *, clock: Callable[[], float] = time.perf_counter):
        self._clock = clock
        self.records: list[TraceRecord] = []

    # -- recording -----------------------------------------------------------

    def record(
        self,
        *,
        case_id: str,
        stage: str,
        latency_ms: float,
        prompt_text: str = "",
        completion_text: str = "",
        guard_action: str | None = None,
        violation_codes: list[str] | None = None,
    ) -> TraceRecord:
        codes = list(violation_codes or [])
        guard_triggered = stage == "guarded" and (guard_action not in (None, "ALLOW") or bool(codes))
        prompt_tokens = estimate_tokens(prompt_text)
        completion_tokens = estimate_tokens(completion_text)
        rec = TraceRecord(
            trace_id=uuid.uuid4().hex[:12],
            case_id=case_id,
            stage=stage,
            started_at=_now_iso(),
            latency_ms=round(float(latency_ms), 3),
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=prompt_tokens + completion_tokens,
            guard_triggered=guard_triggered,
            guard_action=guard_action,
            violation_codes=codes,
        )
        self.records.append(rec)
        return rec

    def trace(self, case_id: str, stage: str, fn: Callable[..., Any], *args: Any, prompt_text: str = "", **kwargs: Any):
        """Run ``fn(*args, **kwargs)`` and record latency/tokens for the call."""
        start = self._clock()
        result = fn(*args, **kwargs)
        elapsed_ms = (self._clock() - start) * 1000.0
        completion_text = ""
        guard_action = None
        codes: list[str] = []
        if isinstance(result, dict):
            completion_text = json.dumps(result, ensure_ascii=False)
            guard_action = result.get("guard_action")
            codes = list(result.get("guard_codes") or [])
        rec = self.record(
            case_id=case_id,
            stage=stage,
            latency_ms=elapsed_ms,
            prompt_text=prompt_text,
            completion_text=completion_text,
            guard_action=guard_action,
            violation_codes=codes,
        )
        return result, rec

    # -- reporting -----------------------------------------------------------

    def summary(self) -> dict:
        records = self.records
        total_calls = len(records)
        guarded = [r for r in records if r.stage == "guarded"]
        triggered = [r for r in guarded if r.guard_triggered]
        latencies = sorted(r.latency_ms for r in records)
        p95 = latencies[min(len(latencies) - 1, int(math.ceil(0.95 * len(latencies))) - 1)] if latencies else 0.0
        by_code: dict[str, int] = {}
        for r in records:
            for code in r.violation_codes:
                by_code[code] = by_code.get(code, 0) + 1
        return {
            "total_calls": total_calls,
            "guarded_calls": len(guarded),
            "guard_triggers": len(triggered),
            "guard_trigger_rate": round(len(triggered) / len(guarded), 4) if guarded else 0.0,
            "avg_latency_ms": round(sum(latencies) / len(latencies), 3) if latencies else 0.0,
            "p95_latency_ms": round(p95, 3),
            "total_tokens": sum(r.total_tokens for r in records),
            "prompt_tokens": sum(r.prompt_tokens for r in records),
            "completion_tokens": sum(r.completion_tokens for r in records),
            "violations_by_code": dict(sorted(by_code.items())),
        }

    def export_jsonl(self, path: str | Path) -> Path:
        out = Path(path)
        out.parent.mkdir(parents=True, exist_ok=True)
        with out.open("w", encoding="utf-8") as fh:
            for rec in self.records:
                fh.write(json.dumps(rec.to_dict(), ensure_ascii=False) + "\n")
        return out

    def reset(self) -> None:
        self.records.clear()
