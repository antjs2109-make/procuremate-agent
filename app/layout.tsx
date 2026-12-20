import type { Metadata } from "next";
import Link from "next/link";

import "./globals.css";

export const metadata: Metadata = {
  title: "ProcureMate Agent — Supplier Quote Review",
  description:
    "Compare supplier quotes, catch price changes, and prepare an evidence-backed review before you approve a purchase. Deterministic calculations, AI explanations.",
  openGraph: {
    title: "ProcureMate Agent — Supplier Quote Review",
    description:
      "Don't miss the change hidden in the quote. Compare a previous and a current supplier quote line by line, with the values behind every flagged item.",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <div className="site-header__inner">
            <Link href="/" className="brand">
              <span className="brand__mark" aria-hidden>
                P
              </span>
              <span>
                ProcureMate
                <small>Quote review agent</small>
              </span>
            </Link>
            <nav className="site-nav" aria-label="Main">
              <Link href="/">Overview</Link>
              <Link href="/review">Quote review</Link>
              <Link href="/agent">The agent</Link>
            </nav>
            <span className="header-spacer" />
            <span className="header-badge">Merry Shipmas 2026 · Fetch.ai</span>
            <Link href="/review?sample=1" className="btn btn--primary btn--sm">
              Try sample data
            </Link>
          </div>
        </header>
        <main>{children}</main>
        <footer className="site-footer">
          <div className="site-footer__inner">
            <div>
              <strong>ProcureMate Agent</strong> — Supplier Quote Review
              <div className="small" style={{ marginTop: 4 }}>
                Built during Merry Shipmas 2026 for the Fetch.ai main challenge.
              </div>
            </div>
            <ul className="legal-lines">
              <li>Numbers are calculated by application logic; AI is not used for arithmetic.</li>
              <li>No purchase is approved, no supplier is selected and no email is sent by this tool.</li>
              <li>Sample quotes are synthetic. Only upload or paste documents you are authorized to process.</li>
            </ul>
          </div>
        </footer>
      </body>
    </html>
  );
}
