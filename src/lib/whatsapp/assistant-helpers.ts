/**
 * Small, pure pieces of the team assistant, kept apart from the database
 * code so they can be tested on their own.
 */

/** India time is UTC+5:30 all year. Stay dates are calendar dates in India. */
export function indiaToday(now = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A YYYY-MM-DD string that names a real calendar day, or null. */
export function readISODate(value: unknown): string | null {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? value : null;
}

const YES = /^(yes|y|yes please|yes add it|confirm|confirmed|haan|haa|ha|han|add it|go ahead|ok add it)[.! ]*$/i;
const NO = /^(no|n|nope|cancel|cancel it|nahi|nahin|na|don'?t|do not|stop)[.! ]*$/i;

export function isConfirmation(text: string): boolean {
  return YES.test(text.trim());
}

export function isRejection(text: string): boolean {
  return NO.test(text.trim());
}

export type HomeOption = { id: string; name: string };

function words(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !["the", "by", "lks", "villa", "w", "with"].includes(w));
}

/**
 * Finds the home a team member means: an exact id, then a name where every
 * word they typed appears ("gather 3bhk", "milano", "wow"). Returns the list
 * of candidates when it is ambiguous, so the assistant can ask which one.
 */
export function matchHome<T extends HomeOption>(
  query: string,
  homes: T[],
): { home: T } | { error: string; candidates: T[] } {
  const trimmed = query.trim();
  const byId = homes.find((h) => h.id === trimmed);
  if (byId) return { home: byId };

  const exact = homes.filter((h) => h.name.toLowerCase() === trimmed.toLowerCase());
  if (exact.length === 1) return { home: exact[0] };

  const wanted = words(trimmed);
  if (wanted.length === 0) return { error: "No home name was given.", candidates: homes };
  const matches = homes.filter((h) => {
    const have = new Set(words(h.name));
    return wanted.every((w) => have.has(w) || [...have].some((x) => x.startsWith(w)));
  });
  if (matches.length === 1) return { home: matches[0] };
  if (matches.length === 0) return { error: `No home matches "${trimmed}".`, candidates: homes };
  return { error: `More than one home matches "${trimmed}".`, candidates: matches };
}

/**
 * Turns stored chat rows into Messages API turns: same-role neighbours are
 * merged (the API wants user and assistant to alternate) and anything before
 * the first team message is dropped, since a conversation must open with the user.
 */
export function toConversation(
  rows: { direction: "INBOUND" | "OUTBOUND"; body: string }[],
): { role: "user" | "assistant"; content: string }[] {
  const turns: { role: "user" | "assistant"; content: string }[] = [];
  for (const row of rows) {
    const role = row.direction === "INBOUND" ? "user" : "assistant";
    if (turns.length === 0 && role === "assistant") continue;
    const last = turns.at(-1);
    if (last && last.role === role) last.content = `${last.content}\n\n${row.body}`;
    else turns.push({ role, content: row.body });
  }
  return turns;
}
