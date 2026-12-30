#!/usr/bin/env python3
"""ProcureMate Agent — PII / secret audit over the files tracked by git.

    python3 scripts/pii_audit.py                 # summary + exit 0 when clean
    python3 scripts/pii_audit.py --out docs/pii_audit.json
    PROCUREMATE_AUDIT_FORBIDDEN="term1,term2" python3 scripts/pii_audit.py

What counts as a finding:
  * an e-mail address outside the reserved `.example` / `example.com` /
    `example.invalid` domains (RFC 2606 — synthetic fixtures only),
  * a Korean mobile number other than the documented synthetic fixture
    `010-1234-5678`, a resident-number-shaped string other than the
    documented synthetic fixture `900101-1234567`, or a card-number shape,
  * a credential shape (private key block, cloud/API tokens, password
    assignment with a literal value),
  * any token listed in the PROCUREMATE_AUDIT_FORBIDDEN environment variable
    (kept out of the repository on purpose),
  * a tracked `.env` file (only `.env.example` is allowed).

The scan is read-only and uses only the standard library.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

SYNTHETIC_EMAIL_DOMAINS = ("example", "example.com", "example.invalid")
SYNTHETIC_PHONES = {"010-1234-5678"}
SYNTHETIC_RRNS = {"900101-1234567"}

EMAIL_RE = re.compile(r"(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
PHONE_RE = re.compile(r"\b01[016789][-. ]?\d{3,4}[-. ]?\d{4}\b")
RRN_RE = re.compile(r"\b\d{6}-[1-4]\d{6}\b")
CARD_RE = re.compile(r"\b(?:\d{4}[- ]){3}\d{4}\b")

SECRET_PATTERNS = [
    ("private_key_block", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("aws_access_key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("github_token", re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b")),
    ("github_fine_grained_pat", re.compile(r"\bgithub_pat_[A-Za-z0-9_]{40,}\b")),
    ("openai_style_key", re.compile(r"\bsk-[A-Za-z0-9]{20,}\b")),
    ("slack_token", re.compile(r"\bxox[baprs]-[0-9A-Za-z-]{10,}\b")),
    ("google_api_key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("generic_secret_assignment", re.compile(
        r"(?i)\b(api[_-]?key|client[_-]?secret|access[_-]?token|auth[_-]?token|password|passwd)\b"
        r"\s*[:=]\s*['\"][^'\"\s]{8,}['\"]")),
]

SKIP_PREFIXES = ("package-lock.json", "docs/pii_audit.json")
EXTRA_FORBIDDEN = [t.strip() for t in os.environ.get("PROCUREMATE_AUDIT_FORBIDDEN", "").split(",") if t.strip()]


def tracked_files() -> list[str]:
    out = subprocess.run(["git", "-C", str(ROOT), "ls-files"], capture_output=True, text=True, check=True).stdout
    return [f for f in out.splitlines() if f and not f.startswith(SKIP_PREFIXES)]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", default=None, help="write the JSON report to this path")
    args = ap.parse_args()

    files = tracked_files()
    findings: list[dict] = []
    synthetic: list[dict] = []
    scanned = 0

    for rel in files:
        if rel != ".env.example" and (rel == ".env" or rel.endswith("/.env")):
            findings.append({"kind": "tracked_env", "file": rel, "line": 0})
            continue
        p = ROOT / rel
        try:
            text = p.read_text(encoding="utf-8")
        except (UnicodeDecodeError, FileNotFoundError):
            continue
        scanned += 1
        for lineno, line in enumerate(text.splitlines(), 1):
            for m in EMAIL_RE.finditer(line):
                addr = m.group(0)
                domain = addr.rsplit("@", 1)[-1].lower()
                if domain in SYNTHETIC_EMAIL_DOMAINS or domain.endswith(".example"):
                    synthetic.append({"kind": "synthetic_email", "value": addr, "file": rel, "line": lineno})
                else:
                    findings.append({"kind": "email", "value": addr, "file": rel, "line": lineno})
            for m in PHONE_RE.finditer(line):
                if m.group(0) in SYNTHETIC_PHONES:
                    synthetic.append({"kind": "synthetic_phone", "value": m.group(0), "file": rel, "line": lineno})
                else:
                    findings.append({"kind": "korean_phone", "value": m.group(0), "file": rel, "line": lineno})
            for m in RRN_RE.finditer(line):
                if m.group(0) in SYNTHETIC_RRNS:
                    synthetic.append({"kind": "synthetic_resident_number", "value": m.group(0), "file": rel, "line": lineno})
                else:
                    findings.append({"kind": "resident_number", "value": m.group(0), "file": rel, "line": lineno})
            for m in CARD_RE.finditer(line):
                findings.append({"kind": "card_number", "value": m.group(0), "file": rel, "line": lineno})
            for name, rx in SECRET_PATTERNS:
                if rx.search(line):
                    findings.append({"kind": "secret", "pattern": name, "file": rel, "line": lineno})
            for term in EXTRA_FORBIDDEN:
                if term and term.lower() in line.lower():
                    findings.append({"kind": "forbidden_term", "term": term, "file": rel, "line": lineno})

    report = {
        "root": ".",
        "files_tracked": len(files),
        "files_scanned": scanned,
        "finding_count": len(findings),
        "findings": findings,
        "synthetic_fixture_matches": len(synthetic),
        "synthetic_fixtures": synthetic,
        "forbidden_terms_checked": len(EXTRA_FORBIDDEN),
        "clean": not findings,
    }
    print(f"pii_audit: tracked {len(files)} · scanned {scanned} · findings {len(findings)} · "
          f"synthetic fixtures {len(synthetic)} · forbidden terms checked {len(EXTRA_FORBIDDEN)}")
    for f in findings:
        print("  FINDING:", f)
    kinds: dict[str, int] = {}
    for s in synthetic:
        kinds[s["kind"]] = kinds.get(s["kind"], 0) + 1
    print("  synthetic fixture matches:", kinds or "none")
    if args.out:
        out = Path(args.out)
        if not out.is_absolute():
            out = ROOT / out
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"written: {out}")
    return 0 if not findings else 1


if __name__ == "__main__":
    sys.exit(main())
