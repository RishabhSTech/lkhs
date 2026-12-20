import { describe, expect, it } from "vitest";
import { resolveExpenseDates } from "./expense-dates";

const iso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

describe("resolveExpenseDates", () => {
  it("keeps the payment date when no month is chosen", () => {
    const r = resolveExpenseDates("2026-12-20");
    expect([iso(r.date), iso(r.paidOn)]).toEqual(["2026-12-20", null]);
  });
  it("treats the same month as no override", () => {
    const r = resolveExpenseDates("2026-12-20", "2026-12");
    expect([iso(r.date), iso(r.paidOn)]).toEqual(["2026-12-20", null]);
  });
  it("counts it in next month but remembers the payment date", () => {
    const r = resolveExpenseDates("2026-12-20", "2027-01");
    expect([iso(r.date), iso(r.paidOn)]).toEqual(["2027-01-01", "2026-12-20"]);
  });
  it("treats null/empty as no override", () => {
    expect(resolveExpenseDates("2026-12-20", null).paidOn).toBeNull();
    expect(resolveExpenseDates("2026-12-20", "").paidOn).toBeNull();
  });
});
