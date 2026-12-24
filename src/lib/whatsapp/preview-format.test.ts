import { describe, expect, it } from "vitest";
import type { WhatsAppTemplate } from "@/lib/whatsapp/client";
import { buildGuestPreviews, buildTeamPreviews, fillTemplate, previewForTap, previewLabel, type PreviewSample } from "@/lib/whatsapp/preview-format";
import { journeyParams } from "@/lib/whatsapp/guest-journey-plan";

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

  it("fills a template with the same values the journey sends", () => {
    const p = previews.find((x) => x.id === "journey_settled_in");
    expect(p?.body).toBe("Hi Ananya, we hope you're settling in well at Gather Villa!");
    expect(p?.status).toBe("PENDING");
    expect(p?.footer).toBe("Lime Kraft Stays");
    expect(p?.buttons).toEqual([
      { id: "menu_cleaning", title: "Request cleaning" },
      { id: "menu_help", title: "Need help" },
    ]);
  });

  it("marks templates that aren't on the account", () => {
    expect(previews.find((x) => x.id === "journey_booking_confirmed")?.status).toBe("MISSING");
  });

  it("uses the home's saved Wi-Fi in the check-in blanks", () => {
    expect(journeyParams("CHECKIN_DETAILS", sample)[3]).toBe("GatherVilla / pass1234");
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
    expect(team.map((t) => t.id)).toEqual(["morning", "plan", "alert_booking", "guest_forward", "guest_request"]);
    expect(team[2].body).toContain("https://www.limekraftstays.com/admin/reservations?code=LK-2026SAMPLE");
    expect(previewLabel({ ...team[0], status: "PENDING" }, 1, 5)).toContain("in Meta's review");
  });
});
