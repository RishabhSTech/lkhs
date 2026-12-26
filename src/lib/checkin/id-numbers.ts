/**
 * Government ID types and numbers for digital check-in. Pure helpers so the
 * form, the API routes and the ID reader all agree on what a valid number
 * looks like. Deliberately lenient outside Aadhaar: a foreign passport or an
 * older driving licence shouldn't stop a guest from checking in.
 */

export const GOVT_ID_TYPES = ["AADHAAR", "PASSPORT", "DRIVING_LICENCE", "VOTER_ID", "OTHER"] as const;
export type GovtIdType = (typeof GOVT_ID_TYPES)[number];

export const ID_TYPE_LABELS: Record<GovtIdType, string> = {
  AADHAAR: "Aadhaar",
  PASSPORT: "Passport",
  DRIVING_LICENCE: "Driving Licence",
  VOTER_ID: "Voter ID",
  OTHER: "Other government ID",
};

export function isGovtIdType(value: unknown): value is GovtIdType {
  return typeof value === "string" && (GOVT_ID_TYPES as readonly string[]).includes(value);
}

/** Upper-case, single spaces, no stray punctuation. Aadhaar becomes
 * "1234 5678 9012" whatever spacing the guest or the photo used. */
export function normalizeIdNumber(type: GovtIdType | null, raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9 /-]/g, "").replace(/\s+/g, " ").trim();
  if (type === "AADHAAR") {
    const digits = cleaned.replace(/\D/g, "");
    if (digits.length === 12) return `${digits.slice(0, 4)} ${digits.slice(4, 8)} ${digits.slice(8)}`;
    return digits;
  }
  return cleaned;
}

/** Returns a message for the guest, or null when the number is acceptable. */
export function idNumberProblem(type: GovtIdType, value: string): string | null {
  const compact = value.replace(/[\s/-]/g, "");
  switch (type) {
    case "AADHAAR":
      return /^[2-9]\d{11}$/.test(compact) ? null : "An Aadhaar number has 12 digits.";
    case "PASSPORT":
      return /^[A-Z0-9]{6,12}$/.test(compact) ? null : "Check the passport number.";
    case "DRIVING_LICENCE":
      return /^[A-Z0-9]{8,20}$/.test(compact) ? null : "Check the driving licence number.";
    case "VOTER_ID":
      return /^[A-Z0-9]{8,12}$/.test(compact) ? null : "Check the Voter ID number.";
    case "OTHER":
      return compact.length >= 4 && compact.length <= 40 ? null : "Enter a valid ID number.";
  }
}

/** What anyone other than the person themselves sees: the last 4 only. */
export function maskIdNumber(value: string | null | undefined): string {
  const compact = (value ?? "").replace(/\s/g, "");
  if (compact.length <= 4) return "••••";
  return `•••• ${compact.slice(-4)}`;
}

/** Best guess at the type from the number's shape - used when the photo
 * reader is unsure which document it saw. */
export function guessIdType(value: string): GovtIdType | null {
  const compact = value.toUpperCase().replace(/[\s/-]/g, "");
  if (/^[2-9]\d{11}$/.test(compact)) return "AADHAAR";
  if (/^[A-Z]\d{7}$/.test(compact)) return "PASSPORT";
  if (/^[A-Z]{3}\d{7}$/.test(compact)) return "VOTER_ID";
  if (/^[A-Z]{2}\d{2}\d{11}$/.test(compact) || /^[A-Z]{2}\d{13}$/.test(compact)) return "DRIVING_LICENCE";
  return null;
}
