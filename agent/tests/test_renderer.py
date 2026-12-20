import json
from pathlib import Path

from renderer import (
    HELP_TEXT,
    money,
    pct,
    render_api_error,
    render_email,
    render_flags,
    render_review,
    render_terms,
    render_unreachable,
    signed_money,
)

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "sample_result.json").read_text(encoding="utf-8"))["result"]
APP = "http://localhost:3000/review"


def test_money_and_percent_formatting():
    assert money(19590, "USD") == "USD 19,590.00"
    assert money(None, "USD") == "not stated"
    assert signed_money(-282, "USD") == "\u2212USD 282.00"
    assert signed_money(900, "USD") == "+USD 900.00"
    assert pct(-0.0141908) == "\u22121.4%"
    assert pct(0.04815) == "+4.8%"
    assert pct(None) == "n/a"


def test_review_reply_uses_calculated_values_only():
    reply = render_review(FIXTURE, APP)
    assert "Q-2026-041 vs Q-2026-014" in reply
    assert "USD 19,590.00" in reply
    assert "\u2212USD 282.00" in reply
    assert "+USD 900.00" in reply
    assert "9 high" in reply
    assert "no purchase order was approved" in reply.lower()
    assert FIXTURE["meta"]["determinismHash"] in reply
    assert len(reply) <= 1900


def test_review_explains_a_misleading_headline():
    reply = render_review(FIXTURE, APP)
    assert "headline total fell only because the scope shrank" in reply.lower()


def test_email_reply_is_labelled_as_unsent():
    reply = render_email(FIXTURE, APP)
    assert "not sent" in reply.lower()
    assert FIXTURE["emailDraft"]["subject"] in reply
    assert "no message has been sent" in reply.lower()
    assert len(reply) <= 1800


def test_flags_reply_lists_each_severity():
    reply = render_flags(FIXTURE)
    assert "Flagged items (16)" in reply
    assert "[HIGH]" in reply
    assert "[MEDIUM]" in reply
    assert "USD 1,630.00" in reply  # stated line amount from the arithmetic flag


def test_terms_reply_only_lists_changes():
    reply = render_terms(FIXTURE)
    assert "Commercial terms that moved" in reply
    assert "Warranty: 24 months → 12 months (weaker)" in reply
    assert "Incoterms" not in reply  # unchanged term is not listed


def test_help_text_states_the_boundary():
    assert "not guessed by a language model" in HELP_TEXT
    assert "do not approve purchases" in HELP_TEXT
    assert "sample" in HELP_TEXT


def test_error_replies_do_not_invent_numbers():
    unreachable = render_unreachable("http://localhost:3000/api/compare")
    assert "will not guess any numbers" in unreachable
    error = render_api_error("NO_LINES", "The previous quote needs at least one line item.")
    assert "NO_LINES" in error
    assert "previous quote needs at least one line item" in error
