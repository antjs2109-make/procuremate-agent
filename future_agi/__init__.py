"""Future AGI adapter for ProcureMate Agent.

A thin, optional layer that maps ProcureMate's deterministic quote review onto
the four Future AGI building blocks:

    Guard     -> future_agi.guard_wrapper.Guard
    Observe   -> future_agi.observe_tracer.ObserveTracer
    Evaluate  -> future_agi.eval_suite.EvalSuite
    Simulate  -> future_agi.simulate_runner.SimulateRunner

Safety / compatibility contract
-------------------------------
* The existing ProcureMate code (`lib/`, `agent/`) is NOT imported or modified
  here. The adapter is a separate package.
* `ENABLE_FUTURE_AGI` is **false by default**. Nothing in this package makes a
  network call, so the deterministic offline simulation always works.
* The Future AGI SDK import is guarded: if the SDK is not installed the adapter
  keeps working in local deterministic mode and simply reports
  ``sdk_available() == False``.
"""

from __future__ import annotations

import importlib
import os
import sys

ENV_FLAG = "ENABLE_FUTURE_AGI"
SDK_MODULE_CANDIDATES = ("futureagi", "fi")

__all__ = [
    "ENV_FLAG",
    "FutureAgiDisabledError",
    "is_enabled",
    "load_sdk",
    "sdk_available",
    "sdk_status",
    "require_enabled",
    "Guard",
    "GuardResult",
    "GuardViolation",
    "ObserveTracer",
    "EvalSuite",
    "SimulateRunner",
    "FutureAgiConfig",
]


class FutureAgiDisabledError(RuntimeError):
    """Raised when a live SDK call is attempted while ENABLE_FUTURE_AGI=false."""


def is_enabled() -> bool:
    """Read the ENABLE_FUTURE_AGI toggle at call time (easy to patch in tests)."""
    raw = os.getenv(ENV_FLAG)
    if raw is None:
        return False
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def load_sdk():
    """Optional import guard: return the Future AGI SDK module or None.

    Never raises — missing SDK, broken install, or an empty module placeholder
    all resolve to ``None`` so the offline adapter keeps working.
    """
    for name in SDK_MODULE_CANDIDATES:
        if name in sys.modules and sys.modules[name] is None:
            # Explicitly blocked import marker (e.g. sys.modules[name] = None).
            continue
        try:
            module = importlib.import_module(name)
        except Exception:  # noqa: BLE001 - an optional dependency must never break the app
            continue
        if module is not None:
            return module
    return None


def sdk_available() -> bool:
    return load_sdk() is not None


def sdk_status() -> dict:
    """Small dict used by the CLI report and tests."""
    enabled = is_enabled()
    available = sdk_available()
    return {
        "enabled": enabled,
        "sdk_installed": available,
        "mode": "sdk" if (enabled and available) else "offline-deterministic",
        "env_flag": ENV_FLAG,
    }


def require_enabled() -> None:
    if not is_enabled():
        raise FutureAgiDisabledError(
            f"{ENV_FLAG}=false — the Future AGI SDK layer is disabled; "
            "the local deterministic adapter (Guard/Observe/Evaluate/Simulate) still works."
        )


def get_config():
    from .config import FutureAgiConfig

    return FutureAgiConfig.from_env()


def __getattr__(name: str):
    """Lazy exports so importing `future_agi` never pulls heavy modules."""
    if name == "FutureAgiConfig":
        from .config import FutureAgiConfig

        return FutureAgiConfig
    if name in {"Guard", "GuardResult", "GuardViolation"}:
        from . import guard_wrapper

        return getattr(guard_wrapper, name)
    if name == "ObserveTracer":
        from .observe_tracer import ObserveTracer

        return ObserveTracer
    if name == "EvalSuite":
        from .eval_suite import EvalSuite

        return EvalSuite
    if name == "SimulateRunner":
        from .simulate_runner import SimulateRunner

        return SimulateRunner
    raise AttributeError(f"module 'future_agi' has no attribute {name!r}")
