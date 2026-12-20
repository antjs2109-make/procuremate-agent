import io
import json
import urllib.error
import urllib.request

import pytest

from quote_client import QuoteApiClient, QuoteApiError


class FakeResponse:
    def __init__(self, payload: dict):
        self._body = json.dumps(payload).encode()

    def read(self):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


@pytest.fixture
def captured(monkeypatch):
    calls = {}

    def fake_urlopen(request, timeout=None):
        calls["url"] = request.full_url
        calls["data"] = json.loads(request.data.decode())
        calls["headers"] = dict(request.header_items())
        calls["timeout"] = timeout
        return FakeResponse({"ok": True, "sample": True, "result": {"current": {"quoteId": "Q-2"}}})

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    return calls


def test_posts_the_expected_payload(captured):
    client = QuoteApiClient("http://localhost:3000/api/compare", timeout=12)
    result = client.compare({"quoteId": "Q-1"}, {"quoteId": "Q-2"}, policy={"maxUnitPriceIncreasePct": 3})
    assert result["current"]["quoteId"] == "Q-2"
    assert captured["url"] == "http://localhost:3000/api/compare"
    assert captured["data"]["previous"] == {"quoteId": "Q-1"}
    assert captured["data"]["policy"] == {"maxUnitPriceIncreasePct": 3}
    assert "buyer" not in captured["data"]
    assert captured["timeout"] == 12


def test_sample_request_sends_only_the_flag(captured):
    client = QuoteApiClient("http://localhost:3000/api/compare")
    client.compare_sample()
    assert captured["data"] == {"sample": True}


def test_http_error_is_mapped_to_the_service_code(monkeypatch):
    body = io.BytesIO(json.dumps({"ok": False, "error": {"code": "CURRENCY_MISMATCH", "message": "USD vs EUR"}}).encode())

    def fake_urlopen(request, timeout=None):
        raise urllib.error.HTTPError(request.full_url, 422, "Unprocessable", {}, body)

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    client = QuoteApiClient("http://localhost:3000/api/compare")
    with pytest.raises(QuoteApiError) as info:
        client.compare_sample()
    assert info.value.code == "CURRENCY_MISMATCH"
    assert "USD vs EUR" in info.value.message
    assert info.value.status == 422


def test_unreachable_service_is_reported(monkeypatch):
    def fake_urlopen(request, timeout=None):
        raise urllib.error.URLError(ConnectionRefusedError("refused"))

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    client = QuoteApiClient("http://localhost:3000/api/compare")
    with pytest.raises(QuoteApiError) as info:
        client.compare_sample()
    assert info.value.code == "API_UNREACHABLE"


def test_non_json_response_is_reported(monkeypatch):
    class HtmlResponse:
        def read(self):
            return b"<html>gateway error</html>"

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

    monkeypatch.setattr(urllib.request, "urlopen", lambda request, timeout=None: HtmlResponse())
    client = QuoteApiClient("http://localhost:3000/api/compare")
    with pytest.raises(QuoteApiError) as info:
        client.compare_sample()
    assert info.value.code == "API_BAD_RESPONSE"


def test_error_body_without_ok_flag(monkeypatch):
    monkeypatch.setattr(
        urllib.request,
        "urlopen",
        lambda request, timeout=None: FakeResponse({"ok": False, "error": {"code": "NO_LINES", "message": "no lines"}}),
    )
    client = QuoteApiClient("http://localhost:3000/api/compare")
    with pytest.raises(QuoteApiError) as info:
        client.compare_sample()
    assert info.value.code == "NO_LINES"
