import { describe, expect, it } from "vitest";
import type { WhatsAppTemplate } from "@/lib/whatsapp/client";
import { buildGuestPreviews, buildTeamPreviews, fillTemplate, previewForTap, previewLabel, type PreviewSample } from "@/lib/whatsapp/preview-format";
import { countTemplateBlanks, journeyParams } from "@/lib/whatsapp/guest-journey-plan";
import { TEMPLATE_DRAFTS } from "@/lib/whatsapp/guest-copy";

const sample: PreviewSample = {
  guestName: "Ananya Sharma",
  name: "Ananya",
  home: "Gather Villa",
  arrives: "Sat 26 Dec",
  leaves: "Mon 28 Dec",
  guests: 4,
  code: "LK-2026SAMPLE",
  checkout: "11 AM",
  mapLink: "https://maps.google.com/?q=1,2",
  wifi: "GatherVilla / pass1234",
  inviteLink: "https://wa.me/910000000000?text=hi",
  guestPhone: "919876543210",
};

const settled: WhatsAppTemplate = {
  name: "lks_settled_in",
  status: "PENDING",
  language: "en",
  components: [
    { type: "BODY", text: "Hi {{1}}, we hope you're settling in well at {{2}}!" },
    { type: "FOOTER", text: "Lime Kraft Stays" },
    { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Request cleaning" }, { type: "QUICK_REPLY", text: "Need help" }] },
  ],
};

describe("fillTemplate", () => {
  it("fills numbered blanks and leaves unknown ones", () => {
    expect(fillTemplate("Hi {{1}}, see you at {{ 2 }} {{3}}", ["Ananya", "Gather Villa"])).toBe("Hi Ananya, see you at Gather Villa {{3}}");
  });
});

describe("buildGuestPreviews", () => {
  const previews = buildGuestPreviews([settled], sample);

  it("shows the new wording, with what Meta has now underneath", () => {
    const p = previews.find((x) => x.id === "journey_settled_in");
    expect(p?.status).toBe("NEW_WORDING");
    expect(p?.body).toContain("Hi Ananya 👋");
    expect(p?.body).toContain("settling in beautifully at *Gather Villa*!");
    expect(p?.body).toContain("Team Lime Kraft Stays");
    expect(p?.buttons?.map((b) => b.id)).toEqual(["menu_cleaning", "menu_something", "menu_help", "menu_extend", "menu_tips"]);
    expect(p?.live?.body).toBe("Hi Ananya, we hope you're settling in well at Gather Villa!");
    expect(p?.live?.status).toBe("PENDING");
    expect(p?.live?.buttons).toEqual([
      { id: "menu_cleaning", title: "Request cleaning" },
      { id: "menu_help", title: "Need help" },
    ]);
  });

  it("shows the newer template alone once Meta approves it", () => {
    const next = { ...settled, name: "lks_settled_in_v2", status: "APPROVED", components: [{ type: "BODY", text: TEMPLATE_DRAFTS.SETTLED_IN.body }] };
    const p = buildGuestPreviews([settled, next], sample).find((x) => x.id === "journey_settled_in");
    expect(p?.status).toBe("APPROVED");
    expect(p?.templateName).toBe("lks_settled_in_v2");
    expect(p?.live).toBeUndefined();
  });

  it("shows the newer template in review with what guests get now underneath", () => {
    const next = { ...settled, name: "lks_settled_in_v2", status: "PENDING", components: [{ type: "BODY", text: TEMPLATE_DRAFTS.SETTLED_IN.body }] };
    const p = buildGuestPreviews([settled, next], sample).find((x) => x.id === "journey_settled_in");
    expect(p?.status).toBe("PENDING");
    expect(p?.body).toContain("settling in beautifully at *Gather Villa*!");
    expect(p?.live?.templateName).toBe("lks_settled_in");
  });

  it("shows a template that isn't on the account as new wording with nothing live", () => {
    const p = previews.find((x) => x.id === "journey_booking_confirmed");
    expect(p?.status).toBe("NEW_WORDING");
    expect(p?.live).toBeUndefined();
    expect(p?.body).toContain("🔖 *Booking reference:* LK-2026SAMPLE");
  });

  it("fills the new check-in wording with the home's details", () => {
    const withCodes = {
      ...sample,
      wifiName: "GatherVilla",
      wifiPassword: "pass1234",
      houseCode: "4321",
      checkInSteps: "Self check-in. Collect the key from the guard.",
      hostContact: "Priya: 98765 43210",
      goodToKnow: "Parking is in the basement.",
    };
    const p = buildGuestPreviews([], withCodes).find((x) => x.id === "journey_checkin_details");
    expect(p?.body).toContain("🕚 *Check-out:* 11 AM");
    expect(p?.body).toContain("🔑 *How to check in*\nSelf check-in. Collect the key from the guard.");
    expect(p?.body).toContain("🚪 *House code:* 4321");
    expect(p?.body).toContain("📞 *Your hosts*\nPriya: 98765 43210");
    expect(p?.body).toContain("Network: GatherVilla\n🔐 Password: pass1234");
    expect(p?.body).toContain("• Parking is in the basement.");
    expect(p?.body).not.toContain("{{");
  });

  it("puts the older Wi-Fi note in the first check-in version's Wi-Fi blank", () => {
    expect(journeyParams("CHECKIN_DETAILS", sample, 6)[3]).toBe("GatherVilla / pass1234");
    expect(journeyParams("CHECKIN_DETAILS", { ...sample, wifi: null, wifiName: "Net", wifiPassword: "pw", houseCode: "99" }, 6)).toEqual([
      "Gather Villa",
      "Ananya",
      "https://maps.google.com/?q=1,2",
      "Net, password pw",
      "The Lime Kraft Stays team, right here on this number",
      "House code: 99. Check-out is by 11 AM. Please make yourself at home, and let us know if you need anything at all.",
    ]);
  });

  it("gives the new check-in version ten values", () => {
    expect(journeyParams("CHECKIN_DETAILS", sample)).toHaveLength(10);
    expect(countTemplateBlanks(TEMPLATE_DRAFTS.CHECKIN_DETAILS.body)).toBe(10);
  });

  it("includes the invite, the linked reply, the tap replies and the holding reply", () => {
    const ids = previews.map((p) => p.id);
    expect(ids[0]).toBe("invite");
    expect(ids).toContain("linked");
    expect(ids).toContain("tap_cleaning");
    expect(ids.at(-1)).toBe("holding");
  });
});

describe("previewForTap", () => {
  it("shows cleaning times after Request cleaning", () => {
    expect(previewForTap("menu_cleaning", sample)?.buttons?.length).toBe(3);
  });
  it("shows the item list after Need something", () => {
    expect(previewForTap("menu_something", sample)?.list?.rows.length).toBe(6);
  });
  it("returns null for an unknown tap", () => {
    expect(previewForTap("button_3", sample)).toBeNull();
  });
});

describe("team previews and labels", () => {
  it("builds the team messages and labels them", () => {
    const team = buildTeamPreviews({ plan: "plan", morning: "morning", s: sample });
    expect(team.map((t) => t.id)).toEqual(["morning", "team_notice", "plan", "alert_booking", "guest_forward", "guest_request"]);
    expect(team[3].body).toContain("https://www.limekraftstays.com/admin/reservations?code=LK-2026SAMPLE");
    expect(previewLabel({ ...team[0], status: "PENDING" }, 1, 5)).toContain("in Meta's review");
  });
});
