"""Configuration for the ProcureMate uAgent.

All values come from the environment so the same module runs locally, on a
plain server, or as an Agentverse hosted agent (where the platform injects its
own variables). Nothing secret is stored in the repository.
"""

from __future__ import annotations

import os
from dataclasses import dataclass

DEFAULT_API_URL = "http://localhost:3000/api/compare"
DEFAULT_APP_URL = "http://localhost:3000"
DEV_SEED = "procuremate-quote-review-dev-seed-change-me"


def _flag(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    api_url: str
    app_url: str
    seed: str
    handle: str
    port: int
    mailbox: bool
    http_timeout: float
    llm_narrative: bool
    asi1_model: str

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            api_url=os.getenv("PROCUREMATE_API_URL", DEFAULT_API_URL).rstrip("/"),
            app_url=os.getenv("PROCUREMATE_APP_URL", DEFAULT_APP_URL).rstrip("/"),
            seed=os.getenv("AGENT_SEED", DEV_SEED),
            handle=os.getenv("PROCUREMATE_AGENT_HANDLE", "procuremate"),
            port=int(os.getenv("PROCUREMATE_AGENT_PORT", "8000")),
            mailbox=_flag("PROCUREMATE_AGENT_MAILBOX", True),
            http_timeout=float(os.getenv("PROCUREMATE_HTTP_TIMEOUT", "30")),
            # Off by default: the deterministic reply is the product.
            llm_narrative=_flag("PROCUREMATE_LLM_NARRATIVE", False),
            asi1_model=os.getenv("PROCUREMATE_ASI1_MODEL", "asi1"),
        )

    def review_url(self, sample: bool = False) -> str:
        return f"{self.app_url}/review?sample=1" if sample else f"{self.app_url}/review"
