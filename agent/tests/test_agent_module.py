import asyncio
import importlib
import json
import sys
from pathlib import Path

from config import DEV_SEED, Settings
from service import QuoteReviewService, ServiceConfig

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "sample_result.json").read_text(encoding="utf-8"))["result"]


def test_settings_defaults(monkeypatch):
    for key in (
        "PROCUREMATE_API_URL",
        "PROCUREMATE_APP_URL",
        "AGENT_SEED",
        "PROCUREMATE_AGENT_HANDLE",
        "PROCUREMATE_AGENT_PORT",
        "PROCUREMATE_AGENT_MAILBOX",
        "PROCUREMATE_LLM_NARRATIVE",
    ):
        monkeypatch.delenv(key, raising=False)
    settings = Settings.from_env()
    assert settings.api_url == "http://localhost:3000/api/compare"
    assert settings.app_url == "http://localhost:3000"
    assert settings.seed == DEV_SEED
    assert settings.handle == "procuremate"
    assert settings.mailbox is True
    assert settings.llm_narrative is False
    assert settings.review_url() == "http://localhost:3000/review"
    assert settings.review_url(sample=True) == "http://localhost:3000/review?sample=1"


def test_settings_from_environment(monkeypatch):
    monkeypatch.setenv("PROCUREMATE_API_URL", "https://procuremate.example/api/compare/")
    monkeypatch.setenv("PROCUREMATE_AGENT_MAILBOX", "0")
    monkeypatch.setenv("PROCUREMATE_LLM_NARRATIVE", "true")
    monkeypatch.setenv("PROCUREMATE_AGENT_PORT", "9100")
    settings = Settings.from_env()
    assert settings.api_url == "https://procuremate.example/api/compare"
    assert settings.mailbox is False
    assert settings.llm_narrative is True
    assert settings.port == 9100


def load_agent_module(monkeypatch):
    monkeypatch.setenv("PROCUREMATE_AGENT_NO_RUN", "1")
    monkeypatch.setenv("PROCUREMATE_AGENT_MAILBOX", "0")
    monkeypatch.setenv("PROCUREMATE_PUBLISH_MANIFEST", "0")
    monkeypatch.setenv("AGENT_SEED", "pytest-fixed-seed-for-procuremate-agent")
    sys.modules.pop("procuremate_agent", None)
    return importlib.import_module("procuremate_agent")


def test_agent_module_registers_the_chat_protocol(monkeypatch):
    module = load_agent_module(monkeypatch)

    assert module.agent.address.startswith("agent1")
    assert module.protocol.spec.name == "AgentChatProtocol"
    assert module.protocol.spec.version == "0.3.0"
    assert Path(module.__file__).name == "procuremate_agent.py"

    message = module.create_text_chat("sample")
    assert message.text() == "sample"
    assert message.content[0].type == "text"


class FakeStorage:
    def __init__(self):
        self.data = {}

    async def get(self, key):
        return self.data.get(key)

    async def set(self, key, value):
        self.data[key] = value


class FakeLogger:
    def info(self, *args, **kwargs):
        pass

    debug = info
    warning = info

    def exception(self, *args, **kwargs):
        raise AssertionError("handler logged an exception")


class FakeContext:
    def __init__(self):
        self.storage = FakeStorage()
        self.logger = FakeLogger()
        self.sent = []

    async def send(self, destination, message):
        self.sent.append((destination, message))


class FakeClient:
    async def compare_sample_async(self):
        return FIXTURE

    async def compare_async(self, previous, current, policy=None, buyer=None):
        return FIXTURE


def test_acp_handler_acknowledges_and_replies(monkeypatch):
    module = load_agent_module(monkeypatch)
    from uagents_core.contrib.protocols.chat import ChatAcknowledgement, ChatMessage, TextContent

    ctx = FakeContext()
    config = ServiceConfig(app_url="http://localhost:3000", api_url="http://localhost:3000/api/compare")
    from procuremate_agent import AgentStorageSessionStore

    monkeypatch.setattr(
        module,
        "build_service",
        lambda context: QuoteReviewService(FakeClient(), AgentStorageSessionStore(context), config),
    )

    message = ChatMessage(content=[TextContent(type="text", text="sample")])
    asyncio.run(module.handle_chat_message(ctx, "agent1qreceiver", message))

    assert len(ctx.sent) == 2
    destination, ack = ctx.sent[0]
    assert destination == "agent1qreceiver"
    assert isinstance(ack, ChatAcknowledgement)
    assert ack.acknowledged_msg_id == message.msg_id

    _, reply = ctx.sent[1]
    assert reply.text().startswith("Meridian Industrial Supply")
    assert "USD 19,590.00" in reply.text()
    assert "no purchase order was approved" in reply.text().lower()
    # The comparison was stored for follow-up questions.
    assert any(key.startswith("last_result:") for key in ctx.storage.data)
