from message_parser import extract_json, parse_message

PAIR = {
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


def test_sample_keyword():
    assert parse_message("sample").kind == "sample"
    assert parse_message("Can you run a quick demo?").kind == "sample"


def test_help_and_greeting():
    assert parse_message("").kind == "help"
    assert parse_message("hello").kind == "help"


def test_compare_request_without_data_asks_for_quotes():
    assert parse_message("compare my supplier quotes please").kind == "needs_quotes"


def test_follow_up_commands():
    assert parse_message("give me the email draft").kind == "email"
    assert parse_message("which flags did you find?").kind == "flags"
    assert parse_message("show the payment terms").kind == "terms"


def test_extracts_a_plain_json_object():
    import json

    payload, problem = extract_json(json.dumps(PAIR))
    assert problem is None
    assert payload is not None and payload["previous"]["quoteId"] == "Q-1"


def test_extracts_json_from_a_code_fence():
    import json

    message = "Here are my quotes:\n```json\n" + json.dumps(PAIR, indent=2) + "\n```\nThanks!"
    parsed = parse_message(message)
    assert parsed.kind == "compare"
    assert parsed.payload is not None
    assert parsed.payload["current"]["quoteId"] == "Q-2"


def test_extracts_json_embedded_in_prose():
    import json

    message = "compare " + json.dumps(PAIR) + " for me"
    parsed = parse_message(message)
    assert parsed.kind == "compare"
    assert parsed.payload is not None


def test_reports_invalid_json():
    parsed = parse_message('{"previous": {"quoteId": "Q-1",}')
    assert parsed.kind == "invalid"
    assert "not a complete one" in (parsed.problem or "")


def test_reports_missing_document():
    parsed = parse_message('{"previous": {"quoteId": "Q-1", "lines": [{"description": "x"}]}}')
    assert parsed.kind == "invalid"
    assert "current" in (parsed.problem or "")


def test_reports_missing_lines():
    parsed = parse_message('{"previous": {"lines": []}, "current": {"lines": []}}')
    assert parsed.kind == "invalid"
    assert "no `lines`" in (parsed.problem or "")


def test_braces_inside_strings_do_not_break_scanning():
    import json

    payload = json.loads(json.dumps(PAIR))
    payload["current"]["lines"][0]["description"] = "Bracket {size 12}"
    parsed = parse_message("here: " + json.dumps(payload))
    assert parsed.kind == "compare"
    assert parsed.payload is not None
    assert parsed.payload["current"]["lines"][0]["description"] == "Bracket {size 12}"
