"""HTTP client for the ProcureMate comparison API.

The agent holds no comparison logic of its own: it sends the two quotes and
renders whatever the deterministic engine returns. Uses the standard library
only, so the module runs on a hosted agent without extra dependencies.
"""

from __future__ import annotations

import asyncio
import json
import urllib.error
import urllib.request
from typing import Any

USER_AGENT = "ProcureMate-Agent/1.0 (+Fetch.ai uagents)"


class QuoteApiError(Exception):
    """A failure the agent can explain to the person in chat."""

    def __init__(self, code: str, message: str, status: int | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


class QuoteApiClient:
    def __init__(self, api_url: str, timeout: float = 30.0) -> None:
        self.api_url = api_url
        self.timeout = timeout

    # -- public API ---------------------------------------------------------

    def compare_sample(self) -> dict[str, Any]:
        return self._post({"sample": True})

    def compare(
        self,
        previous: dict[str, Any],
        current: dict[str, Any],
        *,
        policy: dict[str, Any] | None = None,
        buyer: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {"previous": previous, "current": current}
        if policy:
            payload["policy"] = policy
        if buyer:
            payload["buyer"] = buyer
        return self._post(payload)

    async def compare_async(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        return await asyncio.to_thread(self.compare, *args, **kwargs)

    async def compare_sample_async(self) -> dict[str, Any]:
        return await asyncio.to_thread(self.compare_sample)

    # -- transport ----------------------------------------------------------

    def _post(self, payload: dict[str, Any]) -> dict[str, Any]:
        body = json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(
            self.api_url,
            data=body,
            method="POST",
            headers={"content-type": "application/json", "user-agent": USER_AGENT},
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                raw = response.read().decode("utf-8")
        except urllib.error.HTTPError as error:
            service_code = "API_ERROR"
            detail = ""
            try:
                parsed = json.loads(error.read().decode("utf-8"))
                err = parsed.get("error", {})
                service_code = str(err.get("code", "API_ERROR"))
                detail = str(err.get("message", "")).strip()
            except Exception:  # noqa: BLE001 - the body may not be JSON
                detail = f"HTTP {error.code}"
            raise QuoteApiError(service_code, detail or f"HTTP {error.code}", error.code) from error
        except urllib.error.URLError as error:
            raise QuoteApiError(
                "API_UNREACHABLE",
                f"The comparison service could not be reached at {self.api_url} ({error.reason}).",
            ) from error
        except TimeoutError as error:
            raise QuoteApiError("API_TIMEOUT", f"The comparison service did not answer within {self.timeout:.0f}s.") from error

        try:
            parsed_body = json.loads(raw)
        except json.JSONDecodeError as error:
            raise QuoteApiError("API_BAD_RESPONSE", "The comparison service returned a response that is not JSON.") from error

        if not parsed_body.get("ok") or "result" not in parsed_body:
            err = parsed_body.get("error", {})
            raise QuoteApiError(
                err.get("code", "API_ERROR"),
                err.get("message", "The comparison service rejected the request."),
            )
        return parsed_body["result"]
