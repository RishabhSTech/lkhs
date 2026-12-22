import { describe, expect, it } from "vitest";
import { stayDateParts } from "./format";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("stayDateParts", () => {
  it("shows a one-night stay in one month", () => {
    expect(stayDateParts(d("2026-12-23"), d("2026-12-24"))).toMatchObject({
      days: "23–24", months: "Dec", nights: 1,
    });
  });

  it("shows a longer stay in one month", () => {
    expect(stayDateParts(d("2026-12-25"), d("2026-12-27"))).toMatchObject({
      days: "25–27", months: "Dec", nights: 2,
    });
  });

  it("shows both months for a stay across the new year", () => {
    expect(stayDateParts(d("2026-12-23"), d("2027-01-02"))).toMatchObject({
      days: "23–2", months: "Dec–Jan", nights: 10,
    });
  });

  it("shows both months for a stay across a month end", () => {
    expect(stayDateParts(d("2027-01-30"), d("2027-02-01"))).toMatchObject({
      days: "30–1", months: "Jan–Feb", nights: 2,
    });
  });

  it("treats the same month in different years as different months", () => {
    expect(stayDateParts(d("2026-12-20"), d("2027-12-21")).months).toBe("Dec–Dec");
  });
});
