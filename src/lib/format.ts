export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatCompactCurrency(amount: number): string {
  if (amount >= 10_000_000) return `₹${(amount / 10_000_000).toFixed(2)} Cr`;
  if (amount >= 100_000) return `₹${(amount / 100_000).toFixed(2)} L`;
  if (amount >= 1_000) return `₹${(amount / 1_000).toFixed(1)} K`;
  return `₹${amount}`;
}

export function initials(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** Every time in the panel is shown in India time, whatever time zone the admin's computer is in. */
export const IST = "Asia/Kolkata";

const IST_PARTS = new Intl.DateTimeFormat("en-GB", {
  timeZone: IST,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function istParts(date: Date) {
  const parts: Record<string, string> = {};
  for (const part of IST_PARTS.formatToParts(date)) parts[part.type] = part.value;
  return parts;
}

/** Today (or `date`) as YYYY-MM-DD in India, not UTC: the calendar day the API's dates mean. */
export function istDateISO(date: Date = new Date()): string {
  const p = istParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

/** A timestamp as "2026-11-01 16:00" in India time. */
export function istStamp(date: Date): string {
  const p = istParts(date);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

// A date and time with no offset ("2026-11-05T15:35:10"). The backend stores every time in UTC,
// so one without an offset is UTC too: the browser would otherwise read it as its own local time.
const NO_OFFSET = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

/** A time from the server as a Date. A date alone ("2026-11-05") is that calendar day. */
export function parseServerTime(value: string): Date {
  return new Date(NO_OFFSET.test(value) ? `${value.replace(" ", "T")}Z` : value);
}

const IST_DATE_TIME = new Intl.DateTimeFormat("en-IN", { timeZone: IST, dateStyle: "medium", timeStyle: "short" });
const IST_DATE = new Intl.DateTimeFormat("en-IN", { timeZone: IST, dateStyle: "medium" });

/** A server time in India time: "28 Nov 2026, 3:11 pm". */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "-";
  const date = parseServerTime(value);
  if (Number.isNaN(date.getTime())) return value;
  return IST_DATE_TIME.format(date);
}

/** A server date, or the day of a server time in India: "28 Nov 2026". */
export function formatDate(value: string | null | undefined): string {
  if (!value) return "-";
  const date = parseServerTime(value);
  if (Number.isNaN(date.getTime())) return value;
  return IST_DATE.format(date);
}

/** SNAKE_CASE or snake_case -> "Title Case", case-insensitive on input. */
export function titleCase(value: string): string {
  return value
    .split("_")
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}
