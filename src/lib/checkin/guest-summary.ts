import { maskIdNumber, type GovtIdType } from "./id-numbers";

/** What the check-in pages may show about a saved guest: never the full ID
 * number and never a link to the photo. */
export type GuestSummary = {
  id: string;
  name: string;
  idType: GovtIdType | null;
  maskedIdNumber: string;
  hasPhoto: boolean;
  /** Added as a photo only: staff read the details off the photo. */
  photoOnly: boolean;
};

export function summarizeGuest(row: {
  id: string;
  name: string;
  idType: GovtIdType | null;
  idNumber: string | null;
  idDocumentKey: string | null;
  idDocumentUrl?: string | null;
}): GuestSummary {
  return {
    id: row.id,
    name: row.name,
    idType: row.idType,
    maskedIdNumber: maskIdNumber(row.idNumber),
    hasPhoto: Boolean(row.idDocumentKey || row.idDocumentUrl),
    photoOnly: !row.idNumber && Boolean(row.idDocumentKey || row.idDocumentUrl),
  };
}
