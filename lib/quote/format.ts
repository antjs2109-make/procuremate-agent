/**
 * Formatting helpers for the English quote-review layer.
 * Presentation only — no calculation happens here except rounding for display.
 */

export function formatMoney(value: number, currency: string): string {
  // Currency code first ("USD 1,240.00") so a global reader never has to guess
  // which dollar the number refers to.
  const amount = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return `${currency} ${amount}`;
}

/** Signed money, e.g. "+USD 900.00" / "−USD 282.00" (uses a real minus sign). */
export function formatSignedMoney(value: number, currency: string): string {
  const sign = value < 0 ? "\u2212" : "+";
  return `${sign}${formatMoney(Math.abs(value), currency)}`;
}

export function formatPct(rate: number | null, digits = 1): string {
  if (rate === null || !Number.isFinite(rate)) return "n/a";
  const sign = rate > 0 ? "+" : rate < 0 ? "\u2212" : "";
  return `${sign}${(Math.abs(rate) * 100).toFixed(digits)}%`;
}

export function formatNumber(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) return "n/a";
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatQty(qty: number | null): string {
  if (qty === null) return "—";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(qty);
}

export function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "2-digit", timeZone: "UTC" });
}

export function addDaysISO(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
