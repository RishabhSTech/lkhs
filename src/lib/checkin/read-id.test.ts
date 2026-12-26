import { afterEach, describe, expect, it } from "vitest";
import { ID_READING_SCHEMA, idReaderModel, parseIdReading } from "./read-id";

describe("reading an ID photo", () => {
  afterEach(() => {
    delete process.env.CHECKIN_ID_MODEL;
  });

  it("keeps a clean reading, normalized", () => {
    expect(
      parseIdReading({ is_id_document: true, id_type: "AADHAAR", full_name: "  Priya   Sharma ", id_number: "2345-6789-0123" }),
    ).toEqual({ name: "Priya Sharma", idType: "AADHAAR", idNumber: "2345 6789 0123" });
  });

  it("guesses the type when the reader wasn't sure", () => {
    expect(parseIdReading({ is_id_document: true, id_type: "UNKNOWN", full_name: "Arjun Rao", id_number: "z1234567" })).toEqual({
      name: "Arjun Rao",
      idType: "PASSPORT",
      idNumber: "Z1234567",
    });
  });

  it("drops a number that doesn't fit the document instead of prefilling junk", () => {
    expect(
      parseIdReading({ is_id_document: true, id_type: "AADHAAR", full_name: "Priya Sharma", id_number: "2345 6789" }),
    ).toEqual({ name: "Priya Sharma", idType: "AADHAAR", idNumber: "" });
  });

  it("returns nothing for a photo that isn't an ID or can't be read", () => {
    expect(parseIdReading({ is_id_document: false, id_type: "UNKNOWN", full_name: "", id_number: "" })).toBeNull();
    expect(parseIdReading({ is_id_document: true, id_type: "OTHER", full_name: "", id_number: "" })).toBeNull();
    expect(parseIdReading("not json")).toBeNull();
    expect(parseIdReading({ full_name: "x" })).toBeNull();
  });

  it("asks for every field and nothing else", () => {
    expect(ID_READING_SCHEMA.required).toEqual(["is_id_document", "id_type", "full_name", "id_number"]);
    expect(ID_READING_SCHEMA.additionalProperties).toBe(false);
  });

  it("uses the configured model, with a default", () => {
    expect(idReaderModel()).toBe("claude-opus-5-6");
    process.env.CHECKIN_ID_MODEL = "claude-haiku-5-5";
    expect(idReaderModel()).toBe("claude-haiku-5-5");
  });
});
