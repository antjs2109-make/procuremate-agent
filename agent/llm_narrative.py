"""Optional plain-English polish for the deterministic reply.

The reply is already complete before this module runs. A language model may only
rephrase it: every number, currency amount, quote id and percentage in the
rewritten text must already appear in the original. If anything new appears, the
original text is returned unchanged.

The feature is off unless PROCUREMATE_LLM_NARRATIVE=1 and ASI1_API_KEY is set.
"""

from __future__ import annotations

import os
import re
from typing import Any, Protocol

NUMBER_RE = re.compile(r"\d[\d,]*(?:\.\d+)?")
SYSTEM_PROMPT = (
    "You are editing a procurement review for clarity. "
    "You must not add, remove, or change any number, currency amount, percentage, date or quote id. "
    "You must not add new facts, prices, or recommendations. "
    "Keep the same information and the same closing sentence about no purchase order and no message sent. "
    "Return only the rewritten message, with the same line structure."
)


class CompletionClient(Protocol):
    class chat:  # pragma: no cover - structural typing only
        class completions:
            @staticmethod
            def create(**kwargs: Any) -> Any: ...


def normalise(number: str) -> str:
    value = number.replace(",", "")
    try:
        return format(float(value), ".10g")
    except ValueError:
        return value


def numbers_in(text: str) -> set[str]:
    return {normalise(match.group(0)) for match in NUMBER_RE.finditer(text)}


def guard_numbers(original: str, candidate: str) -> bool:
    """True when the candidate introduces no number that the original did not contain."""
    allowed = numbers_in(original)
    return numbers_in(candidate) <= allowed


def build_client() -> Any | None:
    """Build an ASI-1 client from the environment, or return None."""
    api_key = os.getenv("ASI1_API_KEY")
    base_url = os.getenv("ASI1_BASE_URL", "https://api.asi1.ai/v1")
    if not api_key:
        return None
    try:
        from openai import OpenAI  # imported lazily; optional dependency
    except ImportError:
        return None
    return OpenAI(base_url=base_url, api_key=api_key)


def polish(text: str, *, client: Any | None = None, model: str = "asi1") -> str:
    client = client if client is not None else build_client()
    if client is None:
        return text
    try:
        response = client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": text},
            ],
            temperature=0,
            max_tokens=1200,
        )
        candidate = (response.choices[0].message.content or "").strip()
    except Exception:  # noqa: BLE001 - any model failure falls back to the verified text
        return text
    if not candidate or not guard_numbers(text, candidate):
        return text
    return candidate
