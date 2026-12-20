"""ProcureMate Quote Review Agent — a Fetch.ai uAgent speaking the Agent Chat Protocol.

Flow
    ASI:One (ACP ChatMessage)
        → this agent
        → POST {PROCUREMATE_API_URL}            (Next.js /api/compare)
        → deterministic comparison engine
        → evidence-backed text reply + review link

The agent never calculates prices. If the comparison service cannot answer, the
reply says so instead of estimating.

Run locally (with the web app running on port 3000):
    pip install -r requirements.txt
    cp .env.example .env          # set AGENT_SEED
    python procuremate_agent.py

On Agentverse (hosted agent), the platform starts the process and injects its
own environment; keep the same file and set the secrets in the Agent editor.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

try:  # optional in tests and previews, required for an actual run
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).with_name(".env"))
except ImportError:  # pragma: no cover - dotenv is a convenience only
    pass

from uagents import Agent, Context, Protocol
from uagents_core.contrib.protocols.chat import (
    ChatAcknowledgement,
    ChatMessage,
    TextContent,
    chat_protocol_spec,
)

from config import Settings
from llm_narrative import build_client
from quote_client import QuoteApiClient
from service import LAST_RESULT_KEY, QuoteReviewService, ServiceConfig, SessionStore

DESCRIPTION = (
    "A procurement specialist agent that compares previous and current supplier quotes, "
    "identifies unit-price changes and cost differences, and prepares evidence-based review "
    "notes for purchasing teams. Numbers are calculated deterministically — never guessed by a model. "
    "Ask for \"sample\" to review two synthetic quotes."
)

settings = Settings.from_env()


class AgentStorageSessionStore(SessionStore):
    """Keeps the last comparison per chat sender inside the agent's storage."""

    def __init__(self, ctx: Context) -> None:
        self.ctx = ctx

    @staticmethod
    def _key(session_id: str) -> str:
        return f"{LAST_RESULT_KEY}:{session_id}"

    async def load(self, session_id: str) -> dict[str, Any] | None:
        stored = await self.ctx.storage.get(self._key(session_id))
        if stored is None:
            return None
        if isinstance(stored, str):
            try:
                return json.loads(stored)
            except json.JSONDecodeError:
                return None
        return stored if isinstance(stored, dict) else None

    async def save(self, session_id: str, result: dict[str, Any]) -> None:
        await self.ctx.storage.set(self._key(session_id), json.dumps(result))


def create_text_chat(text: str) -> ChatMessage:
    return ChatMessage(
        timestamp=datetime.now(timezone.utc),
        content=[TextContent(type="text", text=text)],
    )


readme = Path(__file__).with_name("AGENTVERSE_README.md")
agent = Agent(
    name="ProcureMate Quote Review Agent",
    seed=settings.seed,
    port=settings.port,
    mailbox=settings.mailbox,
    handle=settings.handle,
    description=DESCRIPTION,
    version="1.0.0",
    readme_path=str(readme) if readme.exists() else None,
)

protocol = Protocol(spec=chat_protocol_spec)


def build_service(ctx: Context) -> QuoteReviewService:
    client = QuoteApiClient(settings.api_url, timeout=settings.http_timeout)
    config = ServiceConfig(
        app_url=settings.app_url,
        api_url=settings.api_url,
        llm_narrative=settings.llm_narrative,
        asi1_model=settings.asi1_model,
    )
    narrative = build_client() if settings.llm_narrative else None
    return QuoteReviewService(client, AgentStorageSessionStore(ctx), config, narrative=narrative)


@protocol.on_message(ChatMessage)
async def handle_chat_message(ctx: Context, sender: str, msg: ChatMessage) -> None:
    await ctx.send(
        sender,
        ChatAcknowledgement(timestamp=datetime.now(timezone.utc), acknowledged_msg_id=msg.msg_id),
    )

    text = msg.text().strip()
    if not text:
        await ctx.send(sender, create_text_chat("Send a request such as \"sample\" or your two quotes as JSON."))
        return

    ctx.logger.info("chat message from %s (%d chars)", sender, len(text))
    try:
        reply = await build_service(ctx).answer(text, sender)
    except Exception:  # noqa: BLE001 - never leave the person without an answer
        ctx.logger.exception("unhandled error while answering")
        reply = (
            "Something went wrong while preparing the review. No numbers were guessed. "
            "Please try again, or open the ProcureMate web app to compare the quotes."
        )
    await ctx.send(sender, create_text_chat(reply))


@protocol.on_message(ChatAcknowledgement)
async def handle_chat_acknowledgement(ctx: Context, sender: str, msg: ChatAcknowledgement) -> None:
    ctx.logger.debug("acknowledgement from %s for %s", sender, msg.acknowledged_msg_id)


@agent.on_event("startup")
async def announce(ctx: Context) -> None:
    ctx.logger.info("ProcureMate Quote Review Agent")
    ctx.logger.info("address: %s", agent.address)
    ctx.logger.info("handle: @%s", settings.handle)
    ctx.logger.info("comparison API: %s", settings.api_url)
    ctx.logger.info("ASI:One-ready: Agent Chat Protocol 0.3.0 (%s)", chat_protocol_spec.version)


# The manifest is what makes the agent's protocol visible to ASI:One. It is
# switched off only in unit tests, which import this module without a runtime.
PUBLISH_MANIFEST = os.getenv("PROCUREMATE_PUBLISH_MANIFEST", "1") != "0"
agent.include(protocol, publish_manifest=PUBLISH_MANIFEST)


def main() -> None:
    agent.run()


if __name__ == "__main__":
    if os.getenv("PROCUREMATE_AGENT_NO_RUN") == "1":
        print(f"Agent module loaded (address {agent.address}); run skipped because PROCUREMATE_AGENT_NO_RUN=1.")
    else:
        main()
