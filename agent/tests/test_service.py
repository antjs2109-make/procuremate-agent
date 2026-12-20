import asyncio
import json
from pathlib import Path
from typing import Any

from quote_client import QuoteApiError
from service import MemorySessionStore, QuoteReviewService, ServiceConfig

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "sample_result.json").read_text(encoding="utf-8"))["result"]

PAIR_TEXT = json.dumps(
    {
        "previous": {
            "quoteId": "Q-1",
            "vendor": "Acme",
            "issuedAt": "2026-01-10",
            "currency": "USD",
            "lines": [{"description": "Bracket", "unit": "ea", "quantity": 10, "unitPrice": 12.5}],
            "terms": {},
        },
        "current": {
            "quoteId": "Q-2",
            "vendor": "Acme",
            "issuedAt": "2026-02-10",
            "currency": "USD",
            "lines": [{"description": "Bracket", "unit": "ea", "quantity": 10, "unitPrice": 13.5}],
            "terms": {},
        },
    }
)


class FakeClient:
    def __init__(self, *, error: QuoteApiError | None = None):
        self.error = error
        self.compare_calls: list[tuple[Any, Any, Any, Any]] = []
        self.sample_calls = 0

    async def compare_sample_async(self):
        self.sample_calls += 1
        if self.error:
            raise self.error
        return FIXTURE

    async def compare_async(self, previous, current, policy=None, buyer=None):
        self.compare_calls.append((previous, current, policy, buyer))
        if self.error:
            raise self.error
        return FIXTURE


def build(client: FakeClient, llm: bool = False) -> QuoteReviewService:
    return QuoteReviewService(
        client,
        MemorySessionStore(),
        ServiceConfig(app_url="http://localhost:3000", api_url="http://localhost:3000/api/compare", llm_narrative=llm),
    )


def answer(service: QuoteReviewService, text: str, session: str = "user-1") -> str:
    return asyncio.run(service.answer(text, session))


def test_sample_request_returns_a_review():
    service = build(FakeClient())
    reply = answer(service, "sample")
    assert "Q-2026-041 vs Q-2026-014" in reply
    assert "USD 19,590.00" in reply


def test_json_request_forwards_both_quotes_policy_and_buyer():
    client = FakeClient()
    service = build(client)
    payload = json.loads(PAIR_TEXT)
    payload["policy"] = {"maxUnitPriceIncreasePct": 3}
    payload["buyer"] = {"company": "Cobalt"}
    reply = answer(service, json.dumps(payload))
    assert "Q-2026-041" in reply
    previous, current, policy, buyer = client.compare_calls[0]
    assert previous["quoteId"] == "Q-1"
    assert policy == {"maxUnitPriceIncreasePct": 3}
    assert buyer == {"company": "Cobalt"}


def test_follow_up_commands_use_the_stored_result():
    service = build(FakeClient())
    answer(service, "sample")
    email = answer(service, "email")
    flags = answer(service, "flags")
    terms = answer(service, "terms")
    assert "Supplier clarification draft (not sent)" in email
    assert "Flagged items (16)" in flags
    assert "Commercial terms that moved" in terms


def test_follow_up_without_a_review_asks_for_one():
    service = build(FakeClient())
    reply = answer(service, "email")
    assert "no comparison in this conversation yet" in reply


def test_sessions_are_isolated():
    service = build(FakeClient())
    answer(service, "sample", session="a")
    other = answer(service, "flags", session="b")
    assert "no comparison in this conversation yet" in other


def test_unreachable_api_is_reported_without_numbers():
    service = build(FakeClient(error=QuoteApiError("API_UNREACHABLE", "down")))
    reply = answer(service, "sample")
    assert "will not guess any numbers" in reply
    assert "USD" not in reply


def test_validation_error_is_forwarded():
    service = build(FakeClient(error=QuoteApiError("NO_LINES", "The previous quote needs at least one line item.")))
    reply = answer(service, "sample")
    assert "NO_LINES" in reply
    assert "needs at least one line item" in reply


def test_help_request_does_not_call_the_api():
    client = FakeClient()
    service = build(client)
    reply = answer(service, "help")
    assert "ProcureMate" in reply
    assert client.sample_calls == 0


def test_llm_polish_cannot_change_the_numbers():
    service = build(FakeClient(), llm=True)

    class FakeNarrative:
        class chat:
            class completions:
                @staticmethod
                def create(**kwargs):
                    raise RuntimeError("model down")

    service.narrative = FakeNarrative()
    reply = answer(service, "sample")
    assert "USD 19,590.00" in reply
