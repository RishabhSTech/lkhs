import { describe, expect, it } from "vitest";
import { applyGuestFix, guestDetailsSchema, sameIdNumber } from "./guest-input";
import { checkinProgress } from "./progress";
import { idPhotoKey, isIdPhotoKeyFor, mediaTypeForKey } from "./storage-keys";
import { summarizeGuest } from "./guest-summary";

const UUID = "0f8fad5b-d9cb-469f-a165-70867728950e";

describe("check-in progress", () => {
  it("counts the lead and the rest of the adults", () => {
    expect(checkinProgress(10, [{ isPrimary: true, idNumber: null }])).toMatchObject({
      done: 0,
      total: 10,
      othersNeeded: 9,
      othersLeft: 9,
      complete: false,
    });
    const guests = [
      { isPrimary: true, idNumber: "2345 6789 0123" },
      { isPrimary: false, idNumber: "Z1234567" },
      { isPrimary: false, idNumber: "ABC1234567" },
    ];
    expect(checkinProgress(3, guests)).toMatchObject({ done: 3, complete: true, othersLeft: 0 });
  });

  it("counts a photo-only guest as checked in", () => {
    const guests = [
      { isPrimary: true, idNumber: "2345 6789 0123" },
      { isPrimary: false, idNumber: null, idDocumentKey: `checkin/resabc123/${UUID}.jpg` },
    ];
    expect(checkinProgress(2, guests)).toMatchObject({ done: 2, complete: true });
  });

  it("is complete for a solo traveller once the lead is done", () => {
    expect(checkinProgress(1, [{ isPrimary: true, idNumber: "Z1234567" }]).complete).toBe(true);
  });
});

describe("ID photo keys", () => {
  it("only accepts keys made for this booking", () => {
    const key = idPhotoKey("resabc123", UUID, "image/jpeg");
    expect(key).toBe(`checkin/resabc123/${UUID}.jpg`);
    expect(isIdPhotoKeyFor("resabc123", key)).toBe(true);
    expect(isIdPhotoKeyFor("resother1", key)).toBe(false);
    expect(isIdPhotoKeyFor("resabc123", `checkin/resabc123/../resother1/${UUID}.jpg`)).toBe(false);
    expect(isIdPhotoKeyFor("resabc123", `properties/resabc123/${UUID}.jpg`)).toBe(false);
    expect(isIdPhotoKeyFor("resabc123", undefined)).toBe(false);
  });

  it("knows each key's file type", () => {
    expect(mediaTypeForKey(`checkin/resabc123/${UUID}.pdf`)).toBe("application/pdf");
    expect(mediaTypeForKey(`checkin/resabc123/${UUID}.jpg`)).toBe("image/jpeg");
    expect(mediaTypeForKey(`checkin/resabc123/${UUID}.exe`)).toBeNull();
  });
});

describe("guest details", () => {
  it("normalizes and validates against the ID type", () => {
    const ok = guestDetailsSchema.safeParse({ name: " Ravi  Kumar ", idType: "AADHAAR", idNumber: "234567890123" });
    expect(ok.success && ok.data).toMatchObject({ name: "Ravi Kumar", idNumber: "2345 6789 0123" });
    const bad = guestDetailsSchema.safeParse({ name: "Ravi Kumar", idType: "AADHAAR", idNumber: "12345" });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.message).toBe("An Aadhaar number has 12 digits.");
  });

  it("a fix with a blank number keeps the saved one", () => {
    expect(applyGuestFix({ idNumber: "2345 6789 0123" }, { name: "Ravi K", idType: "AADHAAR", idNumber: "" })).toEqual({
      ok: true,
      name: "Ravi K",
      idType: "AADHAAR",
      idNumber: "2345 6789 0123",
    });
    expect(applyGuestFix({ idNumber: null }, { name: "Ravi K", idType: "AADHAAR" })).toEqual({
      ok: false,
      error: "Enter the ID number.",
    });
    // The kept number must still fit a changed ID type.
    expect(applyGuestFix({ idNumber: "Z1234567" }, { name: "Ravi K", idType: "AADHAAR" }).ok).toBe(false);
  });

  it("spots the same ID however it's spaced", () => {
    expect(sameIdNumber("2345 6789 0123", "234567890123")).toBe(true);
    expect(sameIdNumber("z1234567", "Z1234567")).toBe(true);
    expect(sameIdNumber(null, "Z1234567")).toBe(false);
  });

  it("summaries never carry the full number or the photo key", () => {
    const summary = summarizeGuest({
      id: "g1",
      name: "Ravi Kumar",
      idType: "AADHAAR",
      idNumber: "2345 6789 0123",
      idDocumentKey: `checkin/resabc123/${UUID}.jpg`,
    });
    expect(summary).toEqual({
      id: "g1",
      name: "Ravi Kumar",
      idType: "AADHAAR",
      maskedIdNumber: "•••• 0123",
      hasPhoto: true,
      photoOnly: false,
    });
    expect(
      summarizeGuest({ id: "g2", name: "Guest 2", idType: null, idNumber: null, idDocumentKey: `checkin/resabc123/${UUID}.jpg` })
        .photoOnly,
    ).toBe(true);
    expect(JSON.stringify(summary)).not.toContain("6789");
    expect(JSON.stringify(summary)).not.toContain("checkin/");
  });
});
