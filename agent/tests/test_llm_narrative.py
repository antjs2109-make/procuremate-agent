from dataclasses import dataclass

from llm_narrative import guard_numbers, numbers_in, polish

ORIGINAL = (
    "Total USD 19,590.00 (\u2212USD 282.00, \u22121.4%).\n"
    "Flags: 9 high · 4 medium.\n"
    "No purchase order was approved and no message was sent."
)


@dataclass
class Message:
    content: str


@dataclass
class Choice:
    message: Message


@dataclass
class Response:
    choices: list


class FakeClient:
    def __init__(self, content: str | None = None, error: Exception | None = None):
        self.content = content
        self.error = error
        self.calls: list[dict] = []

        outer = self

        class Completions:
            @staticmethod
            def create(**kwargs):
                outer.calls.append(kwargs)
                if outer.error:
                    raise outer.error
                return Response([Choice(Message(outer.content or ""))])

        class Chat:
            completions = Completions()

        self.chat = Chat()


def test_numbers_extraction_normalises_formats():
    assert numbers_in("19,590.00 and 19590 and 19590.0") == {"19590"}


def test_guard_accepts_a_faithful_rewrite():
    candidate = ORIGINAL.replace("Total", "Quoted total")
    assert guard_numbers(ORIGINAL, candidate)


def test_guard_rejects_an_invented_number():
    assert not guard_numbers(ORIGINAL, ORIGINAL + "\nExpected saving: USD 1,000.00")


def test_guard_rejects_a_changed_number():
    assert not guard_numbers(ORIGINAL, ORIGINAL.replace("282.00", "300.00"))


def test_polish_returns_the_candidate_when_it_is_faithful():
    client = FakeClient(content="Quoted total USD 19,590.00 (\u2212USD 282.00, \u22121.4%).\nFlags: 9 high · 4 medium.\nNo purchase order was approved and no message was sent.")
    assert polish(ORIGINAL, client=client).startswith("Quoted total")


def test_polish_falls_back_when_a_number_is_added():
    client = FakeClient(content=ORIGINAL + " Estimated exposure USD 5,000.")
    assert polish(ORIGINAL, client=client) == ORIGINAL


def test_polish_falls_back_on_model_error():
    client = FakeClient(error=RuntimeError("timeout"))
    assert polish(ORIGINAL, client=client) == ORIGINAL


def test_polish_falls_back_on_empty_output():
    client = FakeClient(content="   ")
    assert polish(ORIGINAL, client=client) == ORIGINAL


def test_polish_without_a_client_returns_the_verified_text(monkeypatch):
    monkeypatch.delenv("ASI1_API_KEY", raising=False)
    assert polish(ORIGINAL, client=None) == ORIGINAL
