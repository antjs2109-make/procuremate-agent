"""Conversation logic for the ProcureMate agent, independent of uAgents.

Keeping this layer free of the agent runtime makes the behaviour testable
without a network or a running agent: tests inject a fake comparison API and an
in-memory session store.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from typing import Any, Protocol

from message_parser import ParsedMessage, parse_message
from quote_client import QuoteApiClient, QuoteApiError
from renderer import (
    HELP_TEXT,
    render_api_error,
    render_email,
    render_flags,
    render_review,
    render_terms,
    render_unreachable,
)

LAST_RESULT_KEY = "last_result"


class SessionStore(Protocol):
    async def load(self, session_id: str) -> dict[str, Any] | None: ...

    async def save(self, session_id: str, result: dict[str, Any]) -> None: ...


class MemorySessionStore:
    """In-memory store for tests and local previews."""

    def __init__(self) -> None:
        self._data: dict[str, dict[str, Any]] = {}

    async def load(self, session_id: str) -> dict[str, Any] | None:
        return self._data.get(session_id)

    async def save(self, session_id: str, result: dict[str, Any]) -> None:
        self._data[session_id] = result


NO_REVIEW_TEXT = (
    "There is no comparison in this conversation yet. Type \"sample\" to review the built-in pair, "
    "or send both quotes as JSON — then I can send the draft, the flags or the term table."
)


@dataclass
class ServiceConfig:
    app_url: str
    api_url: str
    llm_narrative: bool = False
    asi1_model: str = "asi1"


class QuoteReviewService:
    def __init__(
        self,
        client: QuoteApiClient,
        store: SessionStore,
        config: ServiceConfig,
        *,
        narrative: Any | None = None,
    ) -> None:
        self.client = client
        self.store = store
        self.config = config
        self.narrative = narrative

    async def answer(self, text: str, session_id: str) -> str:
        parsed = parse_message(text)
        reply = await self._dispatch(parsed, session_id)
        return await self._maybe_polish(reply, parsed.kind)

    async def _dispatch(self, parsed: ParsedMessage, session_id: str) -> str:
        if parsed.kind == "help":
            return HELP_TEXT
        if parsed.kind == "needs_quotes":
            return (
                "I can compare them — please send both quotes as JSON (or type \"sample\" for the built-in pair).\n\n"
                "Each quote needs: quoteId, vendor, issuedAt, currency, lines (description, unit, quantity, unitPrice) "
                "and terms (paymentDays, advancePaymentPct, lateDeliveryPenaltyPctPerWeek, "
                "lateDeliveryPenaltyCapPct, warrantyMonths, priceValidityDays, leadTimeDays, freightIncluded)."
            )
        if parsed.kind == "invalid":
            return parsed.problem or "I could not read that request."

        if parsed.kind == "sample":
            return await self._run(lambda: self.client.compare_sample_async(), session_id, sample=True)

        if parsed.kind == "compare":
            payload = parsed.payload or {}
            return await self._run(
                lambda: self.client.compare_async(
                    payload["previous"],
                    payload["current"],
                    policy=payload.get("policy"),
                    buyer=payload.get("buyer"),
                ),
                session_id,
            )

        result = await self.store.load(session_id)
        if result is None:
            return NO_REVIEW_TEXT
        if parsed.kind == "email":
            return render_email(result, f"{self.config.app_url}/review")
        if parsed.kind == "flags":
            return render_flags(result)
        if parsed.kind == "terms":
            return render_terms(result)
        return HELP_TEXT

    async def _run(self, call: Any, session_id: str, sample: bool = False) -> str:
        try:
            result = await call()
        except QuoteApiError as error:
            if error.code in {"API_UNREACHABLE", "API_TIMEOUT"}:
                return render_unreachable(self.config.api_url)
            return render_api_error(error.code, error.message)
        await self.store.save(session_id, result)
        review_url = f"{self.config.app_url}/review?sample=1" if sample else f"{self.config.app_url}/review"
        return render_review(result, review_url)

    async def _maybe_polish(self, reply: str, kind: str) -> str:
        if not self.config.llm_narrative or kind not in {"sample", "compare"}:
            return reply
        from llm_narrative import polish

        try:
            return await asyncio.to_thread(polish, reply, client=self.narrative, model=self.config.asi1_model)
        except Exception:  # noqa: BLE001 - polish is optional; never fail the reply
            return reply
