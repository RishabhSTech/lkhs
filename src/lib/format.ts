const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export function formatINR(value: number) {
  return inr.format(Math.round(value));
}

/** Compact Indian-style money for KPI tiles: ₹1.82L, ₹4.2Cr, ₹82K. */
export function formatINRCompact(value: number) {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_00_00_000) return `${sign}₹${(abs / 1_00_00_000).toFixed(2)}Cr`;
  if (abs >= 1_00_000) return `${sign}₹${(abs / 1_00_000).toFixed(2)}L`;
  if (abs >= 1_000) return `${sign}₹${Math.round(abs / 1_000)}K`;
  return `${sign}₹${Math.round(abs)}`;
}

export function formatPercent(value: number, digits = 1) {
  return `${value.toFixed(digits)}%`;
}

export function formatDateShort(date: Date | string) {
  return new Date(date).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
}

export function formatDateLong(date: Date | string) {
  return new Date(date).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(date: Date | string) {
  return new Date(date).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatDateRange(from: Date | string, to: Date | string) {
  const a = new Date(from);
  const b = new Date(to);
  const sameMonth =
    a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
  if (sameMonth) {
    return `${a.getDate()}–${b.getDate()} ${b.toLocaleDateString("en-IN", {
      month: "short",
      year: "numeric",
    })}`;
  }
  return `${formatDateShort(a)} – ${formatDateLong(b)}`;
}

export function formatMonth(date: Date | string) {
  return new Date(date).toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
  });
}

/** Chart bucket labels: "2026-11-23" → "23 Nov", "2026-11" → "Nov 2026". */
export function formatBucket(key: string, long = false) {
  if (key.length === 10) {
    return new Date(`${key}T00:00:00Z`).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      ...(long ? { year: "numeric" } : {}),
      timeZone: "UTC",
    });
  }
  return formatMonth(`${key}-01`);
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Parts for the date box on booking lists: big day numbers, the month(s)
 * above them and the night count below. Check-in/out are calendar dates
 * (stored as UTC midnight), so this reads them in UTC.
 *   23–24 Dec          → { days: "23–24", months: "Dec",     nights: 1 }
 *   23 Dec – 2 Jan '27 → { days: "23–2",  months: "Dec–Jan", nights: 10 }
 */
export function stayDateParts(from: Date | string, to: Date | string) {
  const a = new Date(from);
  const b = new Date(to);
  const sameMonth =
    a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear();
  const nights = Math.max(1, Math.round((b.getTime() - a.getTime()) / 86_400_000));
  return {
    days: `${a.getUTCDate()}–${b.getUTCDate()}`,
    months: sameMonth
      ? MONTH_SHORT[a.getUTCMonth()]
      : `${MONTH_SHORT[a.getUTCMonth()]}–${MONTH_SHORT[b.getUTCMonth()]}`,
    nights,
    /** Full range for screen readers and tooltips. */
    label: formatDateRange(a, b),
  };
}
