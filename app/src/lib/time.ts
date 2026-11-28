// Human-readable times relative to the viewer's local day.

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/**
 * "11:00 PM" for today, "tomorrow at 11:00 PM" / "yesterday at 11:00 PM" for the
 * neighbouring days, otherwise "Mon, Dec 1 at 11:00 PM".
 */
export function formatWhen(date: Date, now: Date = new Date(), locale?: string): string {
  const time = date.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  const days = Math.round((startOfDay(date) - startOfDay(now)) / 86_400_000);
  if (days === 0) return time;
  if (days === 1) return `tomorrow at ${time}`;
  if (days === -1) return `yesterday at ${time}`;
  const day = date.toLocaleDateString(locale, {
    weekday: "short", month: "short", day: "numeric",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
  return `${day} at ${time}`;
}

/** formatWhen as a phrase to follow a verb: "at 11:00 PM", "tomorrow at 11:00 PM", "on Mon, Dec 1 at 11:00 PM". */
export function whenPhrase(date: Date, now: Date = new Date(), locale?: string): string {
  const text = formatWhen(date, now, locale);
  if (/^(tomorrow|yesterday) /.test(text)) return text;
  return text.includes(" at ") ? `on ${text}` : `at ${text}`;
}
