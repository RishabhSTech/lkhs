import { describe, expect, it } from "vitest";
import { guessIdType, idNumberProblem, maskIdNumber, normalizeIdNumber } from "./id-numbers";

describe("ID numbers", () => {
  it("normalizes Aadhaar to three groups of four", () => {
    expect(normalizeIdNumber("AADHAAR", "2345-6789 0123")).toBe("2345 6789 0123");
    expect(normalizeIdNumber("AADHAAR", "234567890123")).toBe("2345 6789 0123");
  });

  it("upper-cases and tidies other numbers", () => {
    expect(normalizeIdNumber("PASSPORT", "  z1234567 ")).toBe("Z1234567");
    expect(normalizeIdNumber("VOTER_ID", "abc  1234567")).toBe("ABC 1234567");
  });

  it("checks Aadhaar strictly and the rest leniently", () => {
    expect(idNumberProblem("AADHAAR", "2345 6789 0123")).toBeNull();
    expect(idNumberProblem("AADHAAR", "1234 5678 9012")).not.toBeNull(); // can't start with 0 or 1
    expect(idNumberProblem("AADHAAR", "2345 6789 012")).not.toBeNull();
    expect(idNumberProblem("PASSPORT", "Z1234567")).toBeNull();
    expect(idNumberProblem("PASSPORT", "AB12")).not.toBeNull();
    expect(idNumberProblem("DRIVING_LICENCE", "MH12 20110012345")).toBeNull();
    expect(idNumberProblem("VOTER_ID", "ABC1234567")).toBeNull();
    expect(idNumberProblem("OTHER", "ABC")).not.toBeNull();
  });

  it("masks everything but the last four", () => {
    expect(maskIdNumber("2345 6789 0123")).toBe("•••• 0123");
    expect(maskIdNumber("Z1234567")).toBe("•••• 4567");
    expect(maskIdNumber(null)).toBe("••••");
    expect(maskIdNumber("123")).toBe("••••");
  });

  it("guesses the document from the number's shape", () => {
    expect(guessIdType("2345 6789 0123")).toBe("AADHAAR");
    expect(guessIdType("Z1234567")).toBe("PASSPORT");
    expect(guessIdType("ABC1234567")).toBe("VOTER_ID");
    expect(guessIdType("MH1220110012345")).toBe("DRIVING_LICENCE");
    expect(guessIdType("hello")).toBeNull();
  });
});
