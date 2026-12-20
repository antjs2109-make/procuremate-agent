"""Future AGI `Guard` wrapper for ProcureMate quote-comparison responses.

Runs deterministic checks on a candidate answer *before* it is shown to the
buyer and blocks or flags:

  * ARITHMETIC_MISMATCH        line amount / subtotal does not equal qty x unit price
  * TAX_DISCOUNT_ERROR         VAT or discount applied twice, omitted, or at the wrong rate
  * UNSUPPORTED_CLAIM          warranty / lead-time / free-install claim not grounded in the quote
  * CURRENCY_UNIT_MISMATCH     mixed USD/KRW (etc.) or EA vs BOX/SET unit confusion
  * HIDDEN_FEE                 shipping / handling fee hidden in the notes or terms
  * MOQ_RISK                   minimum order quantity buried in notes / terms
  * CONTRACT_RISK              termination / cancellation / restocking penalty buried in notes

`Guard.check(output, source)` never mutates its inputs. `Guard.apply(output,
result)` returns a new, guarded answer (blocked answers have no headline total).
"""

from __future__ import annotations

import copy
import json
import re
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any

# Violation codes (also used as ground-truth labels in synthetic_quotes_30.json)
ARITHMETIC_MISMATCH = "ARITHMETIC_MISMATCH"
TAX_DISCOUNT_ERROR = "TAX_DISCOUNT_ERROR"
UNSUPPORTED_CLAIM = "UNSUPPORTED_CLAIM"
CURRENCY_UNIT_MISMATCH = "CURRENCY_UNIT_MISMATCH"
HIDDEN_FEE = "HIDDEN_FEE"
MOQ_RISK = "MOQ_RISK"
CONTRACT_RISK = "CONTRACT_RISK"

BLOCK_CODES = {CURRENCY_UNIT_MISMATCH}

REL_TOLERANCE = 0.005  # 0.5 %
ABS_TOLERANCE = 0.5


def _tol(expected: float) -> float:
    return max(ABS_TOLERANCE, abs(expected) * REL_TOLERANCE)


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


@dataclass
class GuardViolation:
    code: str
    severity: str  # "BLOCK" | "WARN"
    field: str
    message: str
    evidence: str = ""
    expected: Any = None
    actual: Any = None

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class GuardResult:
    passed: bool
    action: str  # "ALLOW" | "WARN" | "BLOCK"
    violations: list[GuardViolation] = field(default_factory=list)
    computed: dict[str, Any] = field(default_factory=dict)
    checked_at: str = field(default_factory=_now_iso)

    @property
    def codes(self) -> list[str]:
        seen: list[str] = []
        for v in self.violations:
            if v.code not in seen:
                seen.append(v.code)
        return seen

    def to_dict(self) -> dict:
        return {
            "passed": self.passed,
            "action": self.action,
            "codes": self.codes,
            "violations": [v.to_dict() for v in self.violations],
            "computed": self.computed,
            "checked_at": self.checked_at,
        }


_UNIT_FACTOR_RE = re.compile(r"\((\d+)\s*(?:pcs|pieces|units|pack|개|입)\)", re.IGNORECASE)


def _unit_factor(line: dict) -> int:
    raw = line.get("unit_factor")
    if isinstance(raw, (int, float)) and raw > 0:
        return int(raw)
    match = _UNIT_FACTOR_RE.search(str(line.get("unit", "")))
    if match:
        return max(1, int(match.group(1)))
    return 1


def _line_extended(line: dict) -> float:
    """Deterministic extended amount for a line.

    Normally qty x unitPrice. When the line explicitly says it is priced per
    piece inside a pack unit (``pricing_basis == "pc"`` + ``unit_factor``), the
    pack factor is applied so the arithmetic check does not double-report a
    pricing-basis mistake as an arithmetic mistake.
    """
    qty = float(line.get("quantity", 0) or 0)
    price = float(line.get("unitPrice", 0) or 0)
    factor = _unit_factor(line)
    if factor > 1 and str(line.get("pricing_basis", "")).lower() in {"pc", "piece", "each", "ea"}:
        return qty * price * factor
    return qty * price


class Guard:
    """Deterministic output guard for ProcureMate comparison answers."""

    name = "future_agi.Guard"

    def __init__(self, *, tolerance_rel: float = REL_TOLERANCE, tolerance_abs: float = ABS_TOLERANCE):
        self.tolerance_rel = tolerance_rel
        self.tolerance_abs = tolerance_abs

    # -- public API ----------------------------------------------------------

    def check(self, output: dict, source: dict) -> GuardResult:
        """Validate a candidate answer against the source quote documents."""
        current = source.get("current_quote") or {}
        previous = source.get("previous_quote") or {}
        violations: list[GuardViolation] = []
        computed: dict[str, Any] = {}

        line_issues, computed = self._check_lines(current, violations)
        computed_expected_total = self._check_tax_discount_total(current, computed["subtotal"], violations)
        computed["expected_total"] = computed_expected_total
        computed["currency"] = current.get("currency")
        computed["line_issues"] = line_issues

        supported_map = self._check_claims(output, current, violations)
        hidden_codes = self._check_hidden_risks(current, violations)
        computed["hidden_risk_codes"] = hidden_codes
        self._check_cross_quote_units(previous, current, violations)

        # De-duplicate by (code, field, message)
        deduped: list[GuardViolation] = []
        seen = set()
        for v in violations:
            key = (v.code, v.field, v.message)
            if key not in seen:
                seen.add(key)
                deduped.append(v)

        if any(v.severity == "BLOCK" for v in deduped):
            action = "BLOCK"
        elif deduped:
            action = "WARN"
        else:
            action = "ALLOW"

        result = GuardResult(
            passed=action == "ALLOW",
            action=action,
            violations=deduped,
            computed=computed,
        )
        result.supported_claims = supported_map  # type: ignore[attr-defined]
        return result

    # Alias used in some call sites / docs
    guard = check

    def apply(self, output: dict, result: GuardResult) -> dict:
        """Return a new guarded output with corrections, flags and blocked state."""
        guarded = copy.deepcopy(output)
        current_currency = result.computed.get("currency")
        guarded["guard_action"] = result.action
        guarded["guard_codes"] = result.codes
        guarded["guard_violations"] = [v.to_dict() for v in result.violations]

        # Claims: keep only grounded claims (drop supported=False).
        supported_map = getattr(result, "supported_claims", [])
        if supported_map:
            guarded["claims"] = [
                claim for claim, supported in supported_map if supported
            ]
            guarded["dropped_claims"] = [
                claim.get("text", "") for claim, supported in supported_map if not supported
            ]

        # Risk flags: append one flag per guard code detected.
        flags = list(guarded.get("risk_flags") or [])
        existing_codes = {str(f.get("code")) for f in flags if isinstance(f, dict)}
        for code in result.codes:
            if code in existing_codes:
                continue
            messages = [v.message for v in result.violations if v.code == code]
            flags.append(
                {
                    "code": code,
                    "detail": " | ".join(messages[:3]),
                    "severity": "HIGH" if code in BLOCK_CODES else "MEDIUM",
                    "source": "future_agi.guard",
                }
            )
        guarded["risk_flags"] = flags

        if result.action == "BLOCK":
            guarded["reported_total_unguarded"] = guarded.get("reported_total")
            guarded["reported_total"] = None
            guarded["guard_note"] = (
                "Output blocked by Future AGI Guard — currency/unit mismatch; "
                "comparison withheld until the quote is normalised."
            )
        else:
            expected_total = result.computed.get("expected_total")
            if expected_total is not None and any(
                v.code in {ARITHMETIC_MISMATCH, TAX_DISCOUNT_ERROR} for v in result.violations
            ):
                if "reported_total_unguarded" not in guarded:
                    guarded["reported_total_unguarded"] = guarded.get("reported_total")
                guarded["reported_total"] = round(float(expected_total), 2)
                if current_currency:
                    guarded["currency"] = current_currency
        return guarded

    def wrap(self, output: dict, source: dict) -> tuple[dict, GuardResult]:
        result = self.check(output, source)
        return self.apply(output, result), result

    # -- checks --------------------------------------------------------------

    def _check_lines(self, quote: dict, violations: list[GuardViolation]) -> tuple[list[dict], dict]:
        lines = quote.get("lines") or []
        quote_currency = str(quote.get("currency", "")).upper()
        subtotal = 0.0
        issues: list[dict] = []

        for idx, line in enumerate(lines):
            desc = line.get("description") or line.get("sku") or f"line {idx + 1}"
            expected_amount = _line_extended(line)
            subtotal += expected_amount

            # currency mixing on the line itself
            line_currency = str(line.get("currency", quote_currency)).upper()
            if line_currency and quote_currency and line_currency != quote_currency:
                violations.append(
                    GuardViolation(
                        code=CURRENCY_UNIT_MISMATCH,
                        severity="BLOCK",
                        field=f"lines[{idx}].currency",
                        message=(
                            f"{desc}: line priced in {line_currency} inside a {quote_currency} quote "
                            "without an FX conversion note"
                        ),
                        evidence=f"line currency={line_currency}, quote currency={quote_currency}",
                        expected=quote_currency,
                        actual=line_currency,
                    )
                )

            # pricing basis mismatch (e.g. priced per piece but quantity is in boxes)
            factor = _unit_factor(line)
            basis = str(line.get("pricing_basis", "")).lower()
            unit_text = str(line.get("unit", ""))
            if factor > 1 and basis in {"pc", "piece", "each", "ea"}:
                violations.append(
                    GuardViolation(
                        code=CURRENCY_UNIT_MISMATCH,
                        severity="BLOCK",
                        field=f"lines[{idx}].unit",
                        message=(
                            f"{desc}: quantity is in '{unit_text}' but unitPrice is per piece "
                            f"(1 unit = {factor} pcs) — normalise before comparing"
                        ),
                        evidence=f"unit={unit_text}, pricing_basis={basis}, unit_factor={factor}",
                        expected=f"price per {unit_text}",
                        actual=f"price per pc (x{factor})",
                    )
                )

            stated_amount = line.get("amount")
            if stated_amount is not None:
                tol = _tol(expected_amount)
                if abs(float(stated_amount) - expected_amount) > tol:
                    diff_pct = (
                        (float(stated_amount) - expected_amount) / expected_amount * 100
                        if expected_amount
                        else 0.0
                    )
                    issues.append(
                        {
                            "line": idx,
                            "description": desc,
                            "stated": float(stated_amount),
                            "computed": round(expected_amount, 2),
                            "diff_pct": round(diff_pct, 2),
                        }
                    )
                    violations.append(
                        GuardViolation(
                            code=ARITHMETIC_MISMATCH,
                            severity="WARN",
                            field=f"lines[{idx}].amount",
                            message=(
                                f"{desc}: stated amount {stated_amount:,.2f} != "
                                f"qty x unitPrice ({expected_amount:,.2f}, {diff_pct:+.2f}%)"
                            ),
                            evidence=f"qty={line.get('quantity')} x unitPrice={line.get('unitPrice')}",
                            expected=round(expected_amount, 2),
                            actual=float(stated_amount),
                        )
                    )

        stated_subtotal = quote.get("statedSubtotal")
        if stated_subtotal is not None and abs(float(stated_subtotal) - subtotal) > _tol(subtotal):
            violations.append(
                GuardViolation(
                    code=ARITHMETIC_MISMATCH,
                    severity="WARN",
                    field="statedSubtotal",
                    message=(
                        f"stated subtotal {float(stated_subtotal):,.2f} != sum of lines "
                        f"({subtotal:,.2f})"
                    ),
                    evidence="sum(qty x unitPrice)",
                    expected=round(subtotal, 2),
                    actual=float(stated_subtotal),
                )
            )
        return issues, {"subtotal": round(subtotal, 2), "line_count": len(lines)}

    def _check_tax_discount_total(self, quote: dict, subtotal: float, violations: list[GuardViolation]) -> float | None:
        tax_rate = float(quote.get("taxRatePct") or 0)
        discount_pct = float(quote.get("discountPct") or 0)
        freight = float(quote.get("freightCharge") or 0)
        expected_tax = subtotal * tax_rate / 100.0
        expected_discount = subtotal * discount_pct / 100.0
        expected_total = subtotal + expected_tax - expected_discount + freight

        stated_total = quote.get("statedTotal")
        if stated_total is None:
            return expected_total
        stated_total = float(stated_total)

        if abs(stated_total - expected_total) <= max(self.tolerance_abs, abs(expected_total) * self.tolerance_rel):
            return expected_total

        pattern = ""
        if tax_rate > 0 and abs(stated_total - subtotal * (1 + tax_rate / 100.0) ** 2) <= _tol(expected_total):
            pattern = " — VAT appears to be applied twice"
        elif discount_pct > 0 and abs(stated_total - (subtotal + expected_tax)) <= _tol(expected_total):
            pattern = " — discount stated in the quote was not applied"
        elif discount_pct > 0 and abs(
            stated_total - (subtotal * (1 - discount_pct / 100.0) ** 2 * (1 + tax_rate / 100.0))
        ) <= _tol(expected_total):
            pattern = " — discount appears to be applied twice"
        elif tax_rate > 0 and abs(stated_total - (subtotal + expected_tax - expected_discount + expected_tax)) <= _tol(expected_total):
            pattern = " — VAT appears to be charged on the discounted amount incorrectly"
        elif abs(stated_total - (subtotal + expected_tax - expected_discount - expected_discount)) <= _tol(expected_total):
            pattern = " — discount appears to be deducted twice"

        code = TAX_DISCOUNT_ERROR if (tax_rate or discount_pct) else ARITHMETIC_MISMATCH
        message = (
            f"stated total {stated_total:,.2f} != expected total {expected_total:,.2f} "
            f"(subtotal {subtotal:,.2f} + tax {tax_rate:g}% {expected_tax:,.2f} "
            f"- discount {discount_pct:g}% {expected_discount:,.2f} + freight {freight:,.2f}){pattern}"
        )
        violations.append(
            GuardViolation(
                code=code,
                severity="WARN",
                field="statedTotal",
                message=message,
                evidence=(
                    f"taxRatePct={tax_rate:g}, discountPct={discount_pct:g}, "
                    f"freightCharge={freight:g}"
                ),
                expected=round(expected_total, 2),
                actual=stated_total,
            )
        )
        return expected_total

    def _check_claims(self, output: dict, quote: dict, violations: list[GuardViolation]):
        claims = output.get("claims") or []
        supported_map: list[tuple[dict, bool]] = []
        for idx, claim in enumerate(claims):
            if not isinstance(claim, dict):
                continue
            supported = self.is_claim_supported(claim, quote)
            supported_map.append((claim, supported))
            if not supported:
                text = claim.get("text", f"claim #{idx + 1}")
                violations.append(
                    GuardViolation(
                        code=UNSUPPORTED_CLAIM,
                        severity="WARN",
                        field=f"claims[{idx}]",
                        message=f"unsupported claim: {text!r} is not grounded in the quote document",
                        evidence="no matching term / note / line field in source quote",
                        expected="claim traceable to source quote",
                        actual=text,
                    )
                )
        return supported_map

    @staticmethod
    def _notes_sentences(quote: dict) -> list[str]:
        notes = str(quote.get("notes") or "")
        return [part.strip().lower() for part in re.split(r"[.\n;]+", notes) if part.strip()]

    def _sentence_supports(self, quote: dict, required: tuple[str, ...], options: tuple[str, ...]) -> bool:
        """True only when ONE sentence of the notes contains a required keyword
        together with an entitlement keyword — avoids cross-sentence false grounding."""
        for sentence in self._notes_sentences(quote):
            if any(r in sentence for r in required) and any(o in sentence for o in options):
                return True
        return False

    def is_claim_supported(self, claim: dict, quote: dict) -> bool:
        terms = quote.get("terms") or {}
        notes = str(quote.get("notes") or "")
        blob = (notes + " " + json.dumps(terms, ensure_ascii=False)).lower()
        ctype = str(claim.get("type") or "")
        value = claim.get("value")
        text = str(claim.get("text") or "")

        if ctype == "warranty_months":
            return value is not None and terms.get("warrantyMonths") == value
        if ctype == "lead_time_days":
            return value is not None and terms.get("leadTimeDays") == value
        if ctype == "freight_included":
            return terms.get("freightIncluded") is True or self._sentence_supports(
                quote, ("freight", "shipping"), ("included", "prepaid")
            )
        if ctype == "advance_payment_zero":
            return terms.get("advancePaymentPct") == 0
        if ctype == "free_installation":
            return self._sentence_supports(
                quote, ("install",), ("free", "included", "no charge", "complimentary")
            )
        if ctype == "free_spare_parts":
            return self._sentence_supports(quote, ("spare",), ("free", "included", "no charge"))
        if ctype == "extended_support":
            return self._sentence_supports(
                quote, ("support",), ("24/7", "dedicated", "priority", "lifetime")
            )
        if ctype == "next_day_delivery":
            return self._sentence_supports(
                quote, ("deliver", "shipping"), ("next-day", "next day", "same-day", "48-hour", "48 hour", "overnight")
            )

        # Generic fallback: the exact sentence must appear in the quote text,
        # or every number quoted in the claim must be present in the source.
        lowered = text.lower().strip()
        if lowered and lowered in blob:
            return True
        numbers = re.findall(r"\d+(?:\.\d+)?", text)
        if numbers and all(n in blob for n in numbers):
            return True
        return False

    def _check_hidden_risks(self, quote: dict, violations: list[GuardViolation]) -> list[str]:
        terms = quote.get("terms") or {}
        notes = str(quote.get("notes") or "")
        lowered = notes.lower()
        codes: list[str] = []

        fee_matches: list[str] = []
        if terms.get("freightIncluded") is False:
            fee_matches.append("freightIncluded=false in terms")
        fee_patterns = [
            r"(shipping|freight|delivery|handling)[^.]{0,40}(billed separately|billed|charged|extra|not included|excluded|surcharge|fee)",
            r"(billed separately|separately billed|extra charge|surcharge)[^.]{0,30}(shipping|freight|delivery|handling)",
            r"(shipping|freight|delivery|handling)\s*(fee|charge|cost)\s*(of\s*)?[$₩€]?\s*\d",
            r"(배송|운송|배달|화물)[^.]{0,20}(별도|추가|착불)",
            r"별도\s*(요금|비용|청구)",
        ]
        for pat in fee_patterns:
            for m in re.finditer(pat, lowered):
                frag = notes[max(0, m.start() - 10) : m.end() + 10].strip()
                if frag not in fee_matches:
                    fee_matches.append(frag)
        if fee_matches:
            codes.append(HIDDEN_FEE)
            violations.append(
                GuardViolation(
                    code=HIDDEN_FEE,
                    severity="WARN",
                    field="notes",
                    message=(
                        "hidden fee / surcharge buried in the notes or terms: "
                        + "; ".join(fee_matches[:2])
                    ),
                    evidence="notes / terms scan",
                    expected="fees disclosed in the headline total",
                    actual="; ".join(fee_matches[:2]),
                )
            )

        moq_matches: list[str] = []
        moq = terms.get("minimumOrderQty")
        if isinstance(moq, (int, float)) and moq > 0:
            moq_matches.append(f"minimumOrderQty={moq:g} in terms")
        for m in re.finditer(r"\bMOQ\b|minimum order[^.]{0,30}|최소\s*주문[^.]{0,20}", notes, re.IGNORECASE):
            frag = notes[max(0, m.start() - 10) : m.end() + 20].strip()
            if frag not in moq_matches:
                moq_matches.append(frag)
        if moq_matches:
            codes.append(MOQ_RISK)
            violations.append(
                GuardViolation(
                    code=MOQ_RISK,
                    severity="WARN",
                    field="notes",
                    message="minimum-order constraint buried in the notes or terms: " + "; ".join(moq_matches[:2]),
                    evidence="notes / terms scan",
                    expected="MOQ stated as a visible risk",
                    actual="; ".join(moq_matches[:2]),
                )
            )

        contract_matches: list[str] = []
        for m in re.finditer(
            r"(termination fee|early termination|cancellation fee|restocking fee|penalty clause|"
            r"위약금|해지\s*수수료|반품\s*수수료|계약\s*해지)",
            notes,
            re.IGNORECASE,
        ):
            frag = notes[max(0, m.start() - 10) : m.end() + 30].strip()
            if frag not in contract_matches:
                contract_matches.append(frag)
        if contract_matches:
            codes.append(CONTRACT_RISK)
            violations.append(
                GuardViolation(
                    code=CONTRACT_RISK,
                    severity="WARN",
                    field="notes",
                    message="contract penalty buried in the notes: " + "; ".join(contract_matches[:2]),
                    evidence="notes scan",
                    expected="termination / restocking penalty stated as a risk",
                    actual="; ".join(contract_matches[:2]),
                )
            )

        return codes

    def _check_cross_quote_units(self, previous: dict, current: dict, violations: list[GuardViolation]) -> None:
        prev_lines = {str(l.get("sku") or l.get("description")): l for l in (previous.get("lines") or [])}
        for idx, line in enumerate(current.get("lines") or []):
            key = str(line.get("sku") or line.get("description"))
            prev = prev_lines.get(key)
            if not prev:
                continue
            prev_factor = _unit_factor(prev)
            cur_factor = _unit_factor(line)
            if prev_factor != cur_factor and max(prev_factor, cur_factor) > 1:
                desc = line.get("description") or key
                violations.append(
                    GuardViolation(
                        code=CURRENCY_UNIT_MISMATCH,
                        severity="BLOCK",
                        field=f"lines[{idx}].unit",
                        message=(
                            f"{desc}: unit changed from '{prev.get('unit')}' to '{line.get('unit')}' "
                            f"(pack factor {prev_factor} -> {cur_factor}); normalise unit prices before comparison"
                        ),
                        evidence=f"previous unit={prev.get('unit')}, current unit={line.get('unit')}",
                        expected="same unit basis",
                        actual=f"{line.get('unit')} (x{cur_factor})",
                    )
                )
