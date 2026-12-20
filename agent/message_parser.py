"""Turn an ASI:One chat message into an intent the agent can act on.

Deterministic on purpose: no model decides whether a request is a comparison,
a sample run, or a follow-up question. If a message contains quote data, the
JSON is extracted and checked for the two required documents.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Any, Literal

Kind = Literal["compare", "sample", "email", "flags", "terms", "help", "needs_quotes", "invalid"]


@dataclass(frozen=True)
class ParsedMessage:
    kind: Kind
    payload: dict[str, Any] | None = None
    problem: str | None = None


SAMPLE_WORDS = ("sample", "demo data", "demo", "example quotes", "try it")
EMAIL_WORDS = ("email", "draft", "clarification", "message to the supplier", "supplier note")
FLAG_WORDS = ("flag", "risk", "issue", "problem", "what changed")
TERM_WORDS = ("term", "condition", "payment", "penalty", "warranty", "freight", "incoterm")
HELP_WORDS = ("help", "start", "hello", "hi ", "what can you do", "how do i")


def _scan_object(text: str, start: int) -> str | None:
    """Return the balanced {...} block beginning at `start`, ignoring braces in strings."""
    depth = 0
    in_string = False
    escape = False
    for index in range(start, len(text)):
        char = text[index]
        if in_string:
            if escape:
                escape = False
            elif char == "\\":
                escape = True
            elif char == '"':
                in_string = False
            continue
        if char == '"':
            in_string = True
        elif char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                return text[start : index + 1]
    return None


def extract_json(text: str) -> tuple[dict[str, Any] | None, str | None]:
    """Find and parse the first JSON object in a message. Returns (payload, problem)."""
    fenced = re.search(r"```(?:json)?\s*(.+?)```", text, re.DOTALL | re.IGNORECASE)
    candidate: str | None = None
    if fenced:
        candidate = fenced.group(1).strip()
    else:
        start = text.find("{")
        if start == -1:
            return None, None
        candidate = _scan_object(text, start)

    if not candidate:
        return None, "I could see the start of a JSON object but not a complete one. Please resend the full object."

    try:
        parsed = json.loads(candidate)
    except json.JSONDecodeError as error:
        return None, f"That quote data is not valid JSON ({error.msg} at character {error.pos})."
    if not isinstance(parsed, dict):
        return None, "The quote data must be a JSON object with `previous` and `current` keys."
    return parsed, None


def _pair_problem(payload: dict[str, Any]) -> str | None:
    for key in ("previous", "current"):
        if key not in payload or not isinstance(payload[key], dict):
            return (
                f"The quote data is missing the `{key}` quote. Send one object with both `previous` and `current`, "
                "each containing `quoteId`, `vendor`, `issuedAt`, `currency`, `lines` and `terms`."
            )
        lines = payload[key].get("lines")
        if not isinstance(lines, list) or not lines:
            return f"The `{key}` quote has no `lines`. At least one line item is required."
    return None


def parse_message(text: str) -> ParsedMessage:
    cleaned = (text or "").strip()
    if not cleaned:
        return ParsedMessage("help")

    payload, json_problem = extract_json(cleaned)
    if json_problem:
        return ParsedMessage("invalid", problem=json_problem)
    if payload is not None:
        problem = _pair_problem(payload)
        if problem:
            return ParsedMessage("invalid", payload=payload, problem=problem)
        return ParsedMessage("compare", payload=payload)

    lowered = f" {cleaned.lower()} "
    if any(word in lowered for word in EMAIL_WORDS):
        return ParsedMessage("email")
    if any(word in lowered for word in FLAG_WORDS):
        return ParsedMessage("flags")
    if any(word in lowered for word in TERM_WORDS):
        return ParsedMessage("terms")
    if any(word in lowered for word in SAMPLE_WORDS):
        return ParsedMessage("sample")
    if any(word in lowered for word in HELP_WORDS):
        return ParsedMessage("help")
    if "compar" in lowered or "quote" in lowered:
        return ParsedMessage("needs_quotes")
    return ParsedMessage("help")
