/**
 * WhatsApp addresses people by phone number in international form, digits
 * only (919876543210). Team phones on the site are saved in mixed shapes -
 * "+91 98765 43210", "9876543210", "098765 43210" - so both sides are
 * normalised here before they are compared or sent to.
 */
export function normalizeWhatsAppPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  // 00 international prefix (0091...) and a single trunk 0 (098...).
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  // A bare 10-digit number is Indian: everyone on the team is in India.
  if (digits.length === 10) digits = `91${digits}`;
  if (digits.length < 11 || digits.length > 15) return null;
  return digits;
}

/** Last four digits, for logs that shouldn't carry the full number. */
export function maskPhone(phone: string): string {
  return `…${phone.slice(-4)}`;
}
