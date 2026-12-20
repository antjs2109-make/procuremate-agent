"""Compose chat replies from the comparison result.

Every number printed here is copied from the API response; this module never
computes a price, a percentage or a total. The formatting is fixed, so the same
result always produces the same reply.
"""

from __future__ import annotations

from typing import Any, Iterable

MAX_REVIEW_CHARS = 1900
MAX_EMAIL_CHARS = 1800

HELP_TEXT = """Hi — I'm ProcureMate, a supplier quote review agent.

I compare a previous and a current quote from the same supplier and show what changed in unit prices, the total, and the commercial terms. The numbers are calculated by ProcureMate's comparison engine, not guessed by a language model.

Two ways to use me:
1. Type "sample" to review the built-in pair of synthetic quotes.
2. Paste both quotes as JSON, for example:
{"previous": {"quoteId": "Q-1", "vendor": "Acme", "issuedAt": "2026-01-10", "currency": "USD",
  "lines": [{"description": "Bracket", "unit": "ea", "quantity": 10, "unitPrice": 12.5}],
  "terms": {"paymentDays": 30, "advancePaymentPct": 0, "lateDeliveryPenaltyPctPerWeek": 0.5,
            "lateDeliveryPenaltyCapPct": 10, "warrantyMonths": 24, "priceValidityDays": 60,
            "leadTimeDays": 30, "freightIncluded": true}},
 "current": { ... the same fields for the revised quote ... }}

After a review you can ask for "email" (supplier clarification draft), "flags" (all flagged items) or "terms" (term-by-term table).

I do not approve purchases, choose suppliers, or send messages. For PDF or spreadsheet quotes, use the ProcureMate web app."""


def money(value: float | int | None, currency: str) -> str:
    if value is None:
        return "not stated"
    return f"{currency} {float(value):,.2f}"


def signed_money(value: float | int | None, currency: str) -> str:
    if value is None:
        return "n/a"
    sign = "\u2212" if float(value) < 0 else "+"
    return f"{sign}{currency} {abs(float(value)):,.2f}"


def pct(rate: float | None) -> str:
    if rate is None:
        return "n/a"
    sign = "+" if rate > 0 else "\u2212" if rate < 0 else ""
    return f"{sign}{abs(rate) * 100:.1f}%"


def _short(text: str, limit: int) -> str:
    text = " ".join(str(text).split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _footer(result: dict[str, Any], review_url: str) -> str:
    fingerprint = result.get("meta", {}).get("determinismHash", "")
    return (
        f"Full review with tables and the draft: {review_url}\n"
        f"Calculated by ProcureMate (fingerprint {fingerprint}); no LLM arithmetic. "
        "No purchase order was approved and no message was sent."
    )


def render_review(result: dict[str, Any], review_url: str) -> str:
    currency = result["current"]["currency"]
    totals = result["totals"]
    summary = result["summary"]
    flags = result.get("flags", [])
    vendor = result["current"]["vendor"]
    cur_id = result["current"]["quoteId"]
    prev_id = result["previous"]["quoteId"]

    lines: list[str] = [
        f"{vendor} — {cur_id} vs {prev_id}",
        f"Total {money(totals['currentSubtotal'], currency)} "
        f"({signed_money(totals['delta'], currency)}, {pct(totals['changePct'])} vs {prev_id})",
        f"Same-scope price effect {signed_money(totals['likeForLikeDelta'], currency)} "
        f"({pct(totals['likeForLikeChangePct'])}); scope change {signed_money(totals['scopeDelta'], currency)}",
        f"Flags: {summary['high']} high · {summary['medium']} medium · {summary['low']} low · {summary['info']} info",
        "",
    ]

    if totals["delta"] < 0 and totals["likeForLikeDelta"] > 0:
        lines.append(
            "The headline total fell only because the scope shrank; on the same items prices went up. "
            "Treat it as buying less, not as a price concession."
        )
        lines.append("")

    for index, flag in enumerate(flags[:5], start=1):
        lines.append(f"{index}. [{flag['severity']}] {_short(flag['title'], 110)}")
    if len(flags) > 5:
        lines.append(f"+{len(flags) - 5} more flagged items — ask for \"flags\" or open the full review.")

    points = result.get("negotiationPoints", [])
    if points:
        lines.append("")
        lines.append(f"Negotiation point: {_short(points[0]['ask'], 220)}")

    lines.append("")
    lines.append(_footer(result, review_url))
    return _fit("\n".join(lines), MAX_REVIEW_CHARS)


def render_email(result: dict[str, Any], review_url: str) -> str:
    draft = result.get("emailDraft", {})
    text = (
        f"Supplier clarification draft (not sent)\n"
        f"Subject: {draft.get('subject', '')}\n\n"
        f"{draft.get('body', '')}"
    )
    footer = (
        "\n\n— drafted from the calculated comparison; review and send it yourself. "
        f"No message has been sent.\n{review_url}"
    )
    budget = MAX_EMAIL_CHARS - len(footer)
    if len(text) > budget:
        text = text[: budget - 60].rsplit("\n", 1)[0] + "\n… (shortened here; the full draft is in the web app)"
    return text + footer


def render_flags(result: dict[str, Any]) -> str:
    currency = result["current"]["currency"]
    flags = result.get("flags", [])
    if not flags:
        return "No item exceeded the review thresholds in this comparison."
    lines = [f"Flagged items ({len(flags)}) for {result['current']['quoteId']}:"]
    for index, flag in enumerate(flags[:12], start=1):
        evidence = flag.get("evidence", {})
        prev = evidence.get("previousValue")
        cur = evidence.get("currentValue")
        moved = f" [{prev} → {cur}]" if prev and cur else (f" [{cur}]" if cur else "")
        impact = flag.get("quantifiedImpact")
        tail = f" — quantified {signed_money(impact, currency)}" if impact is not None else ""
        lines.append(f"{index}. [{flag['severity']}] {flag['title']}{moved}{tail}")
    if len(flags) > 12:
        lines.append(f"+{len(flags) - 12} more in the full review.")
    lines.append("")
    lines.append("No purchase order was approved and no message was sent.")
    return _fit("\n".join(lines), MAX_REVIEW_CHARS)


def render_terms(result: dict[str, Any]) -> str:
    terms = result.get("terms", [])
    changed = [t for t in terms if t.get("change") != "same"]
    if not changed:
        return "No commercial term changed between the two quotes."
    lines = [f"Commercial terms that moved ({len(changed)}):"]
    for term in changed:
        label = "weaker" if term.get("change") == "worse" else "improved"
        lines.append(f"- {term['label']}: {term['previous']} → {term['current']} ({label})")
    # Only thresholds that the weaker terms actually touch are worth repeating.
    policy_notes = [t["policyLine"] for t in changed if t.get("policyLine") and t.get("change") == "worse"]
    if policy_notes:
        lines.append("")
        lines.append("Your thresholds: " + "; ".join(sorted(set(policy_notes))))
    lines.append("")
    lines.append("No purchase order was approved and no message was sent.")
    return _fit("\n".join(lines), MAX_REVIEW_CHARS)


def render_unreachable(api_url: str) -> str:
    return (
        "I can explain a quote review, but I cannot reach the ProcureMate comparison service right now, "
        f"so I will not guess any numbers.\n\nService: {api_url}\n"
        "Type \"sample\" to try again once it is available, or open the web app to review your quotes."
    )


def render_api_error(code: str, message: str) -> str:
    return (
        f"The comparison service rejected the request ({code}): {message}\n\n"
        "Send both quotes as JSON with `previous` and `current`, each with quoteId, vendor, issuedAt, currency, "
        "lines and terms — or type \"sample\" for the built-in pair."
    )


def _fit(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    cut = text[: limit - 40].rsplit("\n", 1)[0]
    return f"{cut}\n… (shortened; the full review is in the web app)"


def changed_term_labels(result: dict[str, Any]) -> Iterable[str]:
    return (t["label"] for t in result.get("terms", []) if t.get("change") != "same")
