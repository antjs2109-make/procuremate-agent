"""Configuration for the Future AGI adapter (free-tier safe defaults).

The adapter is OFF by default (`ENABLE_FUTURE_AGI=false`). Every value can be
overridden from the environment so the same code runs locally on the free tier,
in CI (offline / deterministic), and later against a real Future AGI workspace.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

ENV_FLAG = "ENABLE_FUTURE_AGI"

DEFAULT_RATE_LIMIT_PER_MINUTE = 20
DEFAULT_RATE_LIMIT_PER_DAY = 200
DEFAULT_BATCH_SIZE = 5
DEFAULT_MAX_BATCH_SIZE = 10
DEFAULT_TIMEOUT_SECONDS = 15.0
DEFAULT_MAX_RETRIES = 2
DEFAULT_SMOKE_LIMIT = 6


def _flag(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _float(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def default_cache_dir() -> Path:
    return Path(__file__).resolve().parent / ".cache"


@dataclass(frozen=True)
class FutureAgiConfig:
    """Resolved runtime settings for the adapter."""

    enabled: bool = False
    api_key: str | None = None
    base_url: str = "https://api.futureagi.com"
    rate_limit_per_minute: int = DEFAULT_RATE_LIMIT_PER_MINUTE
    rate_limit_per_day: int = DEFAULT_RATE_LIMIT_PER_DAY
    batch_size: int = DEFAULT_BATCH_SIZE
    max_batch_size: int = DEFAULT_MAX_BATCH_SIZE
    timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS
    max_retries: int = DEFAULT_MAX_RETRIES
    smoke_limit: int = DEFAULT_SMOKE_LIMIT
    cache_dir: Path = default_cache_dir()
    dataset_path: Path = Path(__file__).resolve().parents[1] / "data" / "synthetic_quotes_30.json"

    @classmethod
    def from_env(cls) -> "FutureAgiConfig":
        repo_root = Path(__file__).resolve().parents[1]
        cache_raw = os.getenv("FUTURE_AGI_CACHE_DIR")
        dataset_raw = os.getenv("FUTURE_AGI_DATASET")
        return cls(
            enabled=_flag(ENV_FLAG, False),
            api_key=os.getenv("FUTURE_AGI_API_KEY") or None,
            base_url=os.getenv("FUTURE_AGI_BASE_URL", "https://api.futureagi.com").rstrip("/"),
            rate_limit_per_minute=_int("FUTURE_AGI_RATE_LIMIT_PER_MINUTE", DEFAULT_RATE_LIMIT_PER_MINUTE),
            rate_limit_per_day=_int("FUTURE_AGI_RATE_LIMIT_PER_DAY", DEFAULT_RATE_LIMIT_PER_DAY),
            batch_size=_int("FUTURE_AGI_BATCH_SIZE", DEFAULT_BATCH_SIZE),
            max_batch_size=_int("FUTURE_AGI_MAX_BATCH_SIZE", DEFAULT_MAX_BATCH_SIZE),
            timeout_seconds=_float("FUTURE_AGI_TIMEOUT_SECONDS", DEFAULT_TIMEOUT_SECONDS),
            max_retries=_int("FUTURE_AGI_MAX_RETRIES", DEFAULT_MAX_RETRIES),
            smoke_limit=_int("FUTURE_AGI_SMOKE_LIMIT", DEFAULT_SMOKE_LIMIT),
            cache_dir=Path(cache_raw) if cache_raw else default_cache_dir(),
            dataset_path=Path(dataset_raw) if dataset_raw else repo_root / "data" / "synthetic_quotes_30.json",
        )

    def effective_batch_size(self) -> int:
        """Clamp the batch size to the free-tier ceiling."""
        size = max(1, self.batch_size)
        return min(size, max(1, self.max_batch_size))

    def smoke_case_limit(self) -> int:
        """--limit default for the one-per-category smoke run."""
        return max(1, min(self.smoke_limit, 12))
