import { describe, expect, it } from "vitest";
import { pickProperty, rankProperties, resolveListingAlias } from "./match-property";

describe("resolveListingAlias", () => {
  const props = [
    { propertyId: "blue", propertyName: "LKS · Blue House 2BHK", locationArea: "Goa" },
    { propertyId: "g2", propertyName: "LKS · Gather Villa 2BHK", locationArea: "Goa" },
    { propertyId: "g3", propertyName: "Gather 3 BHK", locationArea: "Goa" },
  ];

  it("sends the Sapphire listing to Blue House 2BHK", () => {
    expect(resolveListingAlias("Sapphire 2BHK", props)?.propertyId).toBe("blue");
  });

  it("sends the Gather Villa 2BHK listing to Gather 3 BHK", () => {
    expect(resolveListingAlias("LKS · GATHER VILLA 2BHK", props)?.propertyId).toBe("g3");
  });

  it("leaves other listings alone", () => {
    expect(resolveListingAlias("Milano by LKS", props)).toBeNull();
  });
});

const area = "Goa";
const homes = [
  { propertyId: "sapphire", propertyName: "Sapphire by LKS | Elegant 2BHK Retreat with Pool", locationArea: area },
  { propertyId: "gather", propertyName: "The Gather Villa by LKS", locationArea: area },
  { propertyId: "milano", propertyName: "Milano by LKS | Elegant 3BHK Retreat", locationArea: area },
  { propertyId: "garden", propertyName: "Assagao Garden Villa", locationArea: area },
];

describe("rankProperties", () => {
  it("matches a short listing title on its distinctive word", () => {
    const [best, next] = rankProperties("Sapphire 2BHK", homes);
    expect(best.propertyId).toBe("sapphire");
    expect(best.score).toBeGreaterThanOrEqual(0.4);
    expect(best.score - next.score).toBeGreaterThanOrEqual(0.15);
  });

  it("matches a title with the brand prefix and a bedroom count", () => {
    const [best, next] = rankProperties("LKS · GATHER VILLA 2BHK", homes);
    expect(best.propertyId).toBe("gather");
    expect(best.score).toBeGreaterThanOrEqual(0.4);
    expect(best.score - next.score).toBeGreaterThanOrEqual(0.15);
  });

  it("does not match an unrelated title", () => {
    const [best] = rankProperties("Completely Unrelated Listing Name 12345", homes);
    expect(best.score).toBeLessThan(0.4);
  });

  it("does not pick between two homes that share every word", () => {
    const twins = [
      { propertyId: "a", propertyName: "Lake House One", locationArea: area },
      { propertyId: "b", propertyName: "Lake House Two", locationArea: area },
    ];
    const [best, next] = rankProperties("Lake House", twins);
    expect(best.score - next.score).toBeLessThan(0.15);
  });
});

describe("pickProperty with the live home names", () => {
  const live = [
    ["mountain", "Mountain View 2BHK Apartment", "Palolem"],
    ["sapphire", "LKS · Sapphire 2BHK", "Nipania"],
    ["wow", "LKS · Wow Villa 4BHK | Luxe Stay w/ Water Feature", "Vistara Township"],
    ["urban", "Urban Haven 2BHK | Near C21 & Bombay Hosp", "Mahalaxmi Nagar"],
    ["milano", "Milano by LKS | Elegant 3BHK Retreat with Balcony", "Near The Hub"],
    ["birds", "Birds Nest - Sea View 2BHK Apartment", "Palolem"],
    ["gather", "The Gather Villa | 3BHK | w Private Terrace", "Nipania"],
  ].map(([propertyId, propertyName, locationArea]) => ({ propertyId, propertyName, locationArea }));
  const pick = (title: string) => (resolveListingAlias(title, live) ?? pickProperty(title, live))?.propertyId;

  it.each([
    ["LKS · MILANO 3BHK · PRIVATE BALCONY · NEAR THE HUB", "milano"],
    ["MILANO BY LKS | ELEGANT 3BHK RETREAT WITH BALCONY", "milano"],
    ["LKS · SAPPHIRE | COZY 2BHK | NIPANIA | W'POOL", "sapphire"],
    ["LKS · SAPPHIRE 2BHK IN NIPANIA · NEAR C21 MALL", "sapphire"],
    ["LKS · WOW VILLA 3.5BHK | LUXE STAY W/ PVT TERRACE", "wow"],
    ["LKS · WOW VILLA 4BHK | LUXE STAY W/ WATER FEATURE", "wow"],
    ["LKS · URBAN HAVEN 2BHK | NEAR C21 & BOMBAY HOSP", "urban"],
    ["LKS · GATHER VILLA 2BHK | NEAR C21 & AMBANI HOSPIT", "gather"],
    ["LKS · GATHER VILLA 3BHK · PRIVATE TERRACE, NIPANIA", "gather"],
    ["LKS · Gather Villa 3BHK | w Private Terrace", "gather"],
  ])("matches %s", (title, expected) => {
    expect(pick(title)).toBe(expected);
  });

  it("still leaves a title with no home name unmatched", () => {
    expect(pick("LKS · 2BHK · PRIVATE BALCONY")).toBeUndefined();
  });
});
