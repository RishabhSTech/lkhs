import { z } from "zod";
import { GOVT_ID_TYPES, idNumberProblem, normalizeIdNumber } from "./id-numbers";

/** One guest's details as the check-in form sends them. The ID number is
 * normalized and checked against its type, so "1234-5678-9012" and
 * "123456789012" both save as "1234 5678 9012". */
export const guestDetailsSchema = z
  .object({
    name: z.string().trim().min(2, "Enter the full name as on the ID.").max(120),
    idType: z.enum(GOVT_ID_TYPES, { error: "Pick the ID type." }),
    idNumber: z.string().trim().min(1, "Enter the ID number.").max(60),
    idDocumentKey: z.string().max(200).optional(),
  })
  .transform((g) => ({ ...g, name: g.name.replace(/\s+/g, " "), idNumber: normalizeIdNumber(g.idType, g.idNumber) }))
  .superRefine((g, ctx) => {
    const problem = idNumberProblem(g.idType, g.idNumber);
    if (problem) ctx.addIssue({ code: "custom", path: ["idNumber"], message: problem });
  });

export type GuestDetails = z.infer<typeof guestDetailsSchema>;

export function firstIssue(error: z.ZodError, fallback: string): string {
  return error.issues[0]?.message ?? fallback;
}

/** Same person twice on one booking: compare numbers without spaces. */
export function sameIdNumber(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return a.replace(/\s/g, "").toUpperCase() === b.replace(/\s/g, "").toUpperCase();
}

/** A fix to a saved guest. A blank ID number keeps the one on file, so the
 * lead can correct a name without ever seeing the full number again. */
export const guestFixSchema = z.object({
  name: z.string().trim().min(2, "Enter the full name as on the ID.").max(120),
  idType: z.enum(GOVT_ID_TYPES, { error: "Pick the ID type." }),
  idNumber: z.string().trim().max(60).optional(),
  idDocumentKey: z.string().max(200).optional(),
});

/** Merges a fix onto the saved row and checks the result. */
export function applyGuestFix(
  saved: { idNumber: string | null },
  fix: z.infer<typeof guestFixSchema>,
): { ok: true; name: string; idType: GuestDetails["idType"]; idNumber: string } | { ok: false; error: string } {
  const typed = fix.idNumber?.trim() ? normalizeIdNumber(fix.idType, fix.idNumber) : null;
  const idNumber = typed ?? saved.idNumber;
  if (!idNumber) return { ok: false, error: "Enter the ID number." };
  const problem = idNumberProblem(fix.idType, idNumber);
  if (problem) return { ok: false, error: problem };
  return { ok: true, name: fix.name.replace(/\s+/g, " "), idType: fix.idType, idNumber };
}

/** The rest of the party: just a photo of their ID, nothing typed. */
export const guestPhotoSchema = z.object({ idDocumentKey: z.string().min(1).max(200) });
