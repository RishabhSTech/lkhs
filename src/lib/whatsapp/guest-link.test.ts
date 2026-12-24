import { describe, expect, it } from "vitest";
import { findBookingCode, firstName, guestInviteText, linkedReply, whatsappStartLink } from "@/lib/whatsapp/guest-link";

describe("findBookingCode", () => {
  it("finds a code in the prefilled message, in any case", () => {
    expect(findBookingCode("Hi, my booking is LK-2026K283")).toBe("LK-2026K283");
    expect(findBookingCode("booking lk-2026xfo9ct thanks")).toBe("LK-2026XFO9CT");
  });
  it("ignores text without a code", () => {
    expect(findBookingCode("Is the villa free on Friday?")).toBeNull();
    expect(findBookingCode(null)).toBeNull();
  });
});

describe("invite and reply", () => {
  it("builds a wa.me link with the code typed in", () => {
    expect(whatsappStartLink("911234567890", "LK-2026K283")).toBe(
      "https://wa.me/911234567890?text=Hi%2C%20my%20booking%20is%20LK-2026K283",
    );
  });
  it("uses the guest's first name", () => {
    expect(firstName("Nilay Priyadarshi")).toBe("Nilay");
    expect(guestInviteText({ guestName: "Nilay Priyadarshi", link: "L" })).toContain("Hi Nilay,");
    expect(linkedReply({ guestName: "Shorya", home: "The Gather Villa", code: "LK-1" })).toContain("booking LK-1 at The Gather Villa");
  });
});
