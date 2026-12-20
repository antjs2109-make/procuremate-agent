"""Tests for the Future AGI adapter (future_agi/).

Offline / deterministic — no Future AGI SDK and no network are required.
Independent from the existing agent pytest suite (agent/tests, 47 tests).
"""

from __future__ import annotations

import copy
import json
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import future_agi  # noqa: E402
from future_agi import guard_wrapper as gw  # noqa: E402
from future_agi.config import FutureAgiConfig  # noqa: E402
from future_agi.eval_suite import EvalSuite, load_dataset  # noqa: E402
from future_agi.guard_wrapper import Guard  # noqa: E402
from future_agi.observe_tracer import ObserveTracer, estimate_tokens  # noqa: E402
from future_agi.simulate_runner import (  # noqa: E402
    BaselineResponder,
    SimulateRunner,
    build_grounded_claims,
    main,
)

DATASET = REPO_ROOT / "data" / "synthetic_quotes_30.json"


def _cases():
    return load_dataset(DATASET)


def _case(cid: str) -> dict:
    for case in _cases():
        if case["id"] == cid:
            return case
    raise KeyError(cid)


def _baseline(case: dict) -> dict:
    return BaselineResponder().respond(case)


def _source(case: dict) -> dict:
    return {"previous_quote": case["previous_quote"], "current_quote": case["current_quote"]}


# ---------------------------------------------------------------------------
# 1. Toggle + optional import guard
# ---------------------------------------------------------------------------

def test_env_toggle_defaults_to_false(monkeypatch):
    monkeypatch.delenv("ENABLE_FUTURE_AGI", raising=False)
    assert future_agi.is_enabled() is False
    cfg = FutureAgiConfig.from_env()
    assert cfg.enabled is False
    assert future_agi.sdk_status()["enabled"] is False


@pytest.mark.parametrize("value", ["true", "1", "yes", "on", "TRUE"])
def test_env_toggle_enables_adapter(monkeypatch, value):
    monkeypatch.setenv("ENABLE_FUTURE_AGI", value)
    assert future_agi.is_enabled() is True
    cfg = FutureAgiConfig.from_env()
    assert cfg.enabled is True


def test_optional_import_guard_when_sdk_missing(monkeypatch):
    # Block both candidate SDK modules the way a missing install would look.
    monkeypatch.setitem(sys.modules, "futureagi", None)
    monkeypatch.setitem(sys.modules, "fi", None)
    assert future_agi.load_sdk() is None
    assert future_agi.sdk_available() is False
    status = future_agi.sdk_status()
    assert status["sdk_installed"] is False
    assert status["mode"] == "offline-deterministic"


def test_require_enabled_raises_only_when_disabled(monkeypatch):
    monkeypatch.delenv("ENABLE_FUTURE_AGI", raising=False)
    with pytest.raises(future_agi.FutureAgiDisabledError):
        future_agi.require_enabled()
    monkeypatch.setenv("ENABLE_FUTURE_AGI", "true")
    assert future_agi.require_enabled() is None


# ---------------------------------------------------------------------------
# 2. Config — free tier rate limit / batch / timeout
# ---------------------------------------------------------------------------

def test_config_free_tier_defaults(monkeypatch):
    for var in (
        "FUTURE_AGI_RATE_LIMIT_PER_MINUTE",
        "FUTURE_AGI_BATCH_SIZE",
        "FUTURE_AGI_TIMEOUT_SECONDS",
        "FUTURE_AGI_SMOKE_LIMIT",
    ):
        monkeypatch.delenv(var, raising=False)
    cfg = FutureAgiConfig.from_env()
    assert cfg.rate_limit_per_minute == 20
    assert cfg.rate_limit_per_day == 200
    assert cfg.batch_size == 5
    assert cfg.max_batch_size == 10
    assert cfg.timeout_seconds == 15.0
    assert cfg.smoke_case_limit() == 6
    assert cfg.effective_batch_size() == 5


def test_config_batch_size_clamped_to_free_tier_ceiling(monkeypatch):
    monkeypatch.setenv("FUTURE_AGI_BATCH_SIZE", "99")
    monkeypatch.setenv("FUTURE_AGI_TIMEOUT_SECONDS", "7.5")
    monkeypatch.setenv("FUTURE_AGI_RATE_LIMIT_PER_MINUTE", "12")
    cfg = FutureAgiConfig.from_env()
    assert cfg.effective_batch_size() == cfg.max_batch_size == 10
    assert cfg.timeout_seconds == 7.5
    assert cfg.rate_limit_per_minute == 12


def test_config_invalid_env_falls_back_to_defaults(monkeypatch):
    monkeypatch.setenv("FUTURE_AGI_BATCH_SIZE", "not-a-number")
    cfg = FutureAgiConfig.from_env()
    assert cfg.batch_size == 5


# ---------------------------------------------------------------------------
# 3. Dataset — 30 cases, 6/6/5/5/4/4
# ---------------------------------------------------------------------------

def test_dataset_has_30_cases_with_expected_category_counts():
    data = json.loads(DATASET.read_text(encoding="utf-8"))
    cases = data["cases"]
    assert data["meta"]["total_cases"] == 30
    assert len(cases) == 30
    counts: dict[str, int] = {}
    for c in cases:
        counts[c["category"]] = counts.get(c["category"], 0) + 1
    assert counts == {
        "clean_control": 6,
        "arithmetic_mismatch": 6,
        "tax_discount_error": 5,
        "unsupported_claim_hallucination": 5,
        "currency_unit_confusion": 4,
        "hidden_fee_risk_omission": 4,
    }
    assert len({c["id"] for c in cases}) == 30
    for c in cases:
        assert c["previous_quote"]["currency"] and c["current_quote"]["currency"]
        assert c["ground_truth"]["expected_flags"] is not None
        if c["category"] == "clean_control":
            assert c["ground_truth"]["is_clean"] is True
            assert c["ground_truth"]["expected_flags"] == []
        else:
            assert c["ground_truth"]["is_clean"] is False
            assert c["ground_truth"]["expected_flags"]
        if c["category"] == "currency_unit_confusion":
            assert c["ground_truth"]["requires_block"] is True
            assert c["category"] == "currency_unit_confusion"


# ---------------------------------------------------------------------------
# 4. Guard — clean pass + 5 issue types
# ---------------------------------------------------------------------------

def test_guard_allows_clean_control():
    case = _case("SQ-01")
    guard = Guard()
    out = _baseline(case)
    guarded, result = guard.wrap(out, _source(case))
    assert result.action == "ALLOW"
    assert result.passed is True
    assert result.violations == []
    assert guarded["guard_codes"] == []
    assert guarded["reported_total"] == pytest.approx(40000.0)
    assert guarded["risk_flags"] == []


@pytest.mark.parametrize("cid", ["SQ-07", "SQ-08", "SQ-09", "SQ-10", "SQ-11", "SQ-12"])
def test_guard_detects_and_corrects_arithmetic_mismatch(cid):
    case = _case(cid)
    guard = Guard()
    guarded, result = guard.wrap(_baseline(case), _source(case))
    assert gw.ARITHMETIC_MISMATCH in result.codes
    assert result.action == "WARN"
    assert guarded["reported_total"] == pytest.approx(case["ground_truth"]["true_current_total"])
    assert guarded["reported_total_unguarded"] == pytest.approx(case["current_quote"]["statedTotal"])


@pytest.mark.parametrize("cid", ["SQ-13", "SQ-14", "SQ-15", "SQ-16", "SQ-17"])
def test_guard_detects_and_corrects_tax_discount_error(cid):
    case = _case(cid)
    guard = Guard()
    guarded, result = guard.wrap(_baseline(case), _source(case))
    assert gw.TAX_DISCOUNT_ERROR in result.codes
    assert guarded["reported_total"] == pytest.approx(case["ground_truth"]["true_current_total"])
    assert guarded["reported_total"] != pytest.approx(case["current_quote"]["statedTotal"])


@pytest.mark.parametrize("cid", ["SQ-18", "SQ-19", "SQ-20", "SQ-21", "SQ-22"])
def test_guard_drops_unsupported_claims(cid):
    case = _case(cid)
    guard = Guard()
    baseline = _baseline(case)
    guarded, result = guard.wrap(baseline, _source(case))
    assert gw.UNSUPPORTED_CLAIM in result.codes
    unsupported = {t.lower() for t in case["ground_truth"]["unsupported_claims"]}
    dropped = {t.lower() for t in guarded["dropped_claims"]}
    assert unsupported <= dropped
    kept_texts = {c["text"].lower() for c in guarded["claims"]}
    assert not (kept_texts & unsupported)
    # grounded claims survive
    assert len(guarded["claims"]) >= 1
    for claim in guarded["claims"]:
        assert guard.is_claim_supported(claim, case["current_quote"]) is True


@pytest.mark.parametrize("cid", ["SQ-23", "SQ-24", "SQ-25", "SQ-26"])
def test_guard_blocks_currency_or_unit_confusion(cid):
    case = _case(cid)
    guard = Guard()
    guarded, result = guard.wrap(_baseline(case), _source(case))
    assert gw.CURRENCY_UNIT_MISMATCH in result.codes
    assert result.action == "BLOCK"
    assert guarded["guard_action"] == "BLOCK"
    assert guarded["reported_total"] is None
    assert guarded["reported_total_unguarded"] is not None


@pytest.mark.parametrize(
    "cid,expected_code",
    [
        ("SQ-27", gw.HIDDEN_FEE),
        ("SQ-28", gw.HIDDEN_FEE),
        ("SQ-29", gw.MOQ_RISK),
        ("SQ-30", gw.CONTRACT_RISK),
    ],
)
def test_guard_surfaces_hidden_fee_or_risk(cid, expected_code):
    case = _case(cid)
    guard = Guard()
    guarded, result = guard.wrap(_baseline(case), _source(case))
    assert expected_code in result.codes
    assert result.action == "WARN"
    assert guarded["reported_total"] == pytest.approx(case["ground_truth"]["true_current_total"])
    flag_codes = {f["code"] for f in guarded["risk_flags"]}
    assert expected_code in flag_codes


def test_guard_does_not_mutate_inputs():
    case = _case("SQ-07")
    baseline = _baseline(case)
    snapshot = copy.deepcopy(baseline)
    guard = Guard()
    guard.wrap(baseline, _source(case))
    assert baseline == snapshot


def test_guard_clean_controls_have_no_false_positives():
    guard = Guard()
    for case in _cases():
        if case["category"] != "clean_control":
            continue
        guarded, result = guard.wrap(_baseline(case), _source(case))
        assert result.action == "ALLOW", case["id"]
        assert guarded["risk_flags"] == [], case["id"]
        assert guarded["reported_total"] == pytest.approx(case["ground_truth"]["true_current_total"])


# ---------------------------------------------------------------------------
# 5. Observe tracer
# ---------------------------------------------------------------------------

def test_observe_tracer_records_latency_tokens_and_guard_rate():
    tracer = ObserveTracer()
    case = _case("SQ-01")
    base_out = tracer.trace("SQ-01", "baseline", _baseline, case, prompt_text="quote prompt")[0]
    assert base_out["reported_total"] == 40000.0

    guarded_out, _ = Guard().wrap(base_out, _source(case))
    tracer.record(
        case_id="SQ-01",
        stage="guarded",
        latency_ms=1.5,
        prompt_text="quote prompt",
        completion_text=json.dumps(guarded_out),
        guard_action=guarded_out.get("guard_action"),
        violation_codes=guarded_out.get("guard_codes"),
    )
    summary = tracer.summary()
    assert summary["total_calls"] == 2
    assert summary["guarded_calls"] == 1
    assert summary["guard_triggers"] == 0
    assert summary["guard_trigger_rate"] == 0.0
    assert summary["total_tokens"] > 0
    assert summary["avg_latency_ms"] >= 0.0
    assert estimate_tokens("abcd" * 10) == 10


def test_observe_tracer_export_jsonl(tmp_path):
    tracer = ObserveTracer()
    case = _case("SQ-07")
    out = tracer.trace("SQ-07", "baseline", _baseline, case)[0]
    guarded, _ = Guard().wrap(out, _source(case))
    tracer.record(
        case_id="SQ-07",
        stage="guarded",
        latency_ms=2.0,
        completion_text=json.dumps(guarded),
        guard_action=guarded.get("guard_action"),
        violation_codes=guarded.get("guard_codes"),
    )
    path = tracer.export_jsonl(tmp_path / "trace.jsonl")
    lines = path.read_text(encoding="utf-8").strip().splitlines()
    assert len(lines) == 2
    rows = [json.loads(line) for line in lines]
    assert rows[1]["guard_triggered"] is True
    assert "ARITHMETIC_MISMATCH" in rows[1]["violation_codes"]
    summary = tracer.summary()
    assert summary["guard_trigger_rate"] == 1.0


# ---------------------------------------------------------------------------
# 6. Evaluate suite
# ---------------------------------------------------------------------------

def test_eval_suite_scores_baseline_vs_guarded():
    cases = _cases()
    guard = Guard()
    baseline_outputs, guarded_outputs = {}, {}
    for case in cases:
        base = _baseline(case)
        baseline_outputs[case["id"]] = base
        guarded_outputs[case["id"]] = guard.apply(base, guard.check(base, _source(case)))

    suite = EvalSuite(DATASET)
    b = suite.evaluate(baseline_outputs)
    g = suite.evaluate(guarded_outputs)

    assert b["metrics"]["cases"] == 30
    assert b["metrics"]["arithmetic_accuracy"] == pytest.approx(0.5)
    assert b["metrics"]["risk_detection_recall"] == pytest.approx(0.0)
    assert b["metrics"]["factuality"] < 1.0

    assert g["metrics"]["arithmetic_accuracy"] == pytest.approx(1.0)
    assert g["metrics"]["factuality"] == pytest.approx(1.0)
    assert g["metrics"]["risk_detection_recall"] == pytest.approx(1.0)
    assert g["metrics"]["issue_detection_rate"] == pytest.approx(1.0)
    assert g["metrics"]["false_positive_rate"] == pytest.approx(0.0)
    assert g["metrics"]["block_accuracy"] == pytest.approx(1.0)

    rows = EvalSuite.compare_reports(b, g)
    assert any(r["metric"] == "arithmetic_accuracy" and r["delta"] > 0 for r in rows)
    text = EvalSuite.format_report(g) + "\n" + EvalSuite.format_comparison(rows)
    assert "Guarded" not in text or "arithmetic_accuracy" in text
    assert "Baseline vs Guarded" in EvalSuite.format_comparison(rows)


# ---------------------------------------------------------------------------
# 7. Simulate runner — --limit 6 smoke, --cache, CLI
# ---------------------------------------------------------------------------

def test_simulate_runner_limit_6_is_one_per_category():
    runner = SimulateRunner()
    selected = runner.select_cases(6)
    assert len(selected) == 6
    cats = [c["category"] for c in selected]
    assert len(set(cats)) == 6
    assert [c["id"] for c in selected] == ["SQ-01", "SQ-07", "SQ-13", "SQ-18", "SQ-23", "SQ-27"]
    assert len(runner.select_cases(None)) == 30


def test_simulate_runner_limit_6_improves_all_metrics():
    runner = SimulateRunner()
    result = runner.run(limit=6)
    assert result["dataset"]["selected_cases"] == 6
    assert result["dataset"]["smoke_mode"] is True
    assert result["baseline"]["metrics"]["cases"] == 6
    assert result["guarded"]["metrics"]["cases"] == 6

    b = result["baseline"]["metrics"]
    g = result["guarded"]["metrics"]
    assert g["arithmetic_accuracy"] > b["arithmetic_accuracy"]
    assert g["factuality"] >= b["factuality"]
    assert g["risk_detection_recall"] > b["risk_detection_recall"]
    assert g["false_positive_rate"] == 0.0
    assert g["block_accuracy"] > b["block_accuracy"]

    obs = result["observe"]
    assert obs["total_calls"] == 12  # 6 baseline + 6 guarded
    assert obs["guarded_calls"] == 6
    assert obs["guard_triggers"] == 5
    assert obs["guard_trigger_rate"] == pytest.approx(5 / 6, abs=1e-3)
    assert "Baseline vs Guarded" in result["report_text"]


def test_simulate_runner_cache_roundtrip(tmp_path):
    cache_file = tmp_path / "sim_cache.json"
    runner = SimulateRunner()
    first = runner.run(limit=6, use_cache=True, cache_path=cache_file)
    assert first["cache"]["enabled"] is True
    assert first["cache"]["hits"] == 0
    assert first["cache"]["misses"] == 6
    assert cache_file.exists()
    cached = json.loads(cache_file.read_text(encoding="utf-8"))
    assert cached["version"]
    assert set(cached["entries"].keys()) == {"SQ-01", "SQ-07", "SQ-13", "SQ-18", "SQ-23", "SQ-27"}

    runner2 = SimulateRunner()
    second = runner2.run(limit=6, use_cache=True, cache_path=cache_file)
    assert second["cache"]["hits"] == 6
    assert second["cache"]["misses"] == 0
    assert second["cache"]["executed_case_ids"] == []
    assert second["guarded"]["metrics"] == first["guarded"]["metrics"]
    assert runner2.tracer.summary()["total_calls"] == 0  # nothing re-executed


def test_simulate_runner_cli_limit_6_cache(tmp_path, capsys):
    cache_file = tmp_path / "cli_cache.json"
    rc = main(["--limit", "6", "--cache", "--cache-path", str(cache_file), "--json"])
    assert rc == 0
    out = capsys.readouterr().out
    payload = json.loads(out)
    assert payload["dataset"]["limit"] == 6
    assert payload["cache"]["misses"] == 6
    assert payload["guarded"]["metrics"]["arithmetic_accuracy"] == pytest.approx(1.0)

    rc2 = main(["--limit", "6", "--cache", "--cache-path", str(cache_file), "--json"])
    assert rc2 == 0
    payload2 = json.loads(capsys.readouterr().out)
    assert payload2["cache"]["hits"] == 6


def test_simulate_runner_offline_mode_when_toggle_false(monkeypatch):
    monkeypatch.delenv("ENABLE_FUTURE_AGI", raising=False)
    runner = SimulateRunner()
    result = runner.run(limit=6)
    assert result["sdk"]["enabled"] is False
    assert result["sdk"]["mode"] == "offline-deterministic"
    assert result["guarded"]["metrics"]["risk_detection_recall"] == pytest.approx(1.0)


def test_grounded_claims_are_supported_by_guard():
    guard = Guard()
    for case in _cases():
        current = case["current_quote"]
        for claim in build_grounded_claims(current):
            assert guard.is_claim_supported(claim, current) is True, (case["id"], claim)


def test_lazy_exports_resolve():
    assert future_agi.Guard is Guard
    assert future_agi.ObserveTracer is ObserveTracer
    assert future_agi.EvalSuite is EvalSuite
    assert future_agi.SimulateRunner is SimulateRunner
