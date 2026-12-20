"""Print the agent's reply for one message, without running a uAgent.

The comparison API must be running (npm run dev in the repository root).

    python preview.py "sample"
    python preview.py --json my-quotes.json --follow-up email
"""

from __future__ import annotations

import argparse
import asyncio
from pathlib import Path

from config import Settings
from quote_client import QuoteApiClient
from service import MemorySessionStore, QuoteReviewService, ServiceConfig


async def run(message: str, follow_up: str | None) -> None:
    settings = Settings.from_env()
    service = QuoteReviewService(
        QuoteApiClient(settings.api_url, timeout=settings.http_timeout),
        MemorySessionStore(),
        ServiceConfig(app_url=settings.app_url, api_url=settings.api_url),
    )
    print("─" * 72)
    print(f"USER · {message[:120]}")
    print("─" * 72)
    print(await service.answer(message, "preview"))
    if follow_up:
        print()
        print("─" * 72)
        print(f"USER · {follow_up}")
        print("─" * 72)
        print(await service.answer(follow_up, "preview"))


def main() -> None:
    parser = argparse.ArgumentParser(description="Preview ProcureMate agent replies")
    parser.add_argument("message", nargs="?", default="sample")
    parser.add_argument("--json", type=Path, help="file containing the two-quote JSON payload")
    parser.add_argument("--follow-up", help="second message, e.g. email / flags / terms")
    args = parser.parse_args()
    message = args.json.read_text(encoding="utf-8") if args.json else args.message
    asyncio.run(run(message, args.follow_up))


if __name__ == "__main__":
    main()
