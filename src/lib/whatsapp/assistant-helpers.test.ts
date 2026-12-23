import { describe, expect, it } from "vitest";
import { indiaToday, isConfirmation, isRejection, matchHome, readISODate, toConversation } from "./assistant-helpers";

const HOMES = [
  { id: "p1", name: "The Gather Villa | 3BHK | w Private Terrace" },
  { id: "p2", name: "Milano by LKS | Elegant 3BHK Retreat with Balcony" },
  { id: "p3", name: "LKS · Wow Villa 4BHK | Luxe Stay w/ Water Feature" },
  { id: "p4", name: "LKS · Blue House 2BHK" },
];

describe("indiaToday", () => {
  it("rolls over at midnight India time, not UTC", () => {
    expect(indiaToday(new Date("2026-12-22T18:29:00Z"))).toBe("2026-12-22");
    expect(indiaToday(new Date("2026-12-22T18:31:00Z"))).toBe("2026-12-23");
  });
});

describe("readISODate", () => {
  it("accepts real dates only", () => {
    expect(readISODate("2026-12-31")).toBe("2026-12-31");
    expect(readISODate("2026-02-30")).toBeNull();
    expect(readISODate("31-12-2026")).toBeNull();
    expect(readISODate(20261231)).toBeNull();
  });
});

describe("YES and NO", () => {
  it("only plain confirmations count as YES", () => {
    for (const t of ["yes", "YES", "Yes.", "haan", "confirm", "add it", "go ahead!"]) expect(isConfirmation(t)).toBe(true);
    for (const t of ["yes but change the dates", "ok", "maybe", "yes 4 adults"]) expect(isConfirmation(t)).toBe(false);
  });
  it("recognises a no", () => {
    for (const t of ["no", "No.", "cancel", "nahi"]) expect(isRejection(t)).toBe(true);
    expect(isRejection("no, make it 3 nights")).toBe(false);
  });
});

describe("matchHome", () => {
  it("finds a home from a short name", () => {
    expect(matchHome("gather", HOMES)).toEqual({ home: HOMES[0] });
    expect(matchHome("Milano", HOMES)).toEqual({ home: HOMES[1] });
    expect(matchHome("wow villa", HOMES)).toEqual({ home: HOMES[2] });
    expect(matchHome("p4", HOMES)).toEqual({ home: HOMES[3] });
  });
  it("asks when a name fits several homes or none", () => {
    const several = matchHome("3bhk", HOMES);
    expect("candidates" in several && several.candidates.map((h) => h.id)).toEqual(["p1", "p2"]);
    const none = matchHome("sapphire", HOMES);
    expect("error" in none && none.error).toContain("No home matches");
  });
});

describe("toConversation", () => {
  it("starts with the team member and merges neighbours of the same side", () => {
    expect(
      toConversation([
        { direction: "OUTBOUND", body: "alert" },
        { direction: "INBOUND", body: "hi" },
        { direction: "INBOUND", body: "today?" },
        { direction: "OUTBOUND", body: "2 check-ins" },
      ]),
    ).toEqual([
      { role: "user", content: "hi\n\ntoday?" },
      { role: "assistant", content: "2 check-ins" },
    ]);
  });
});
