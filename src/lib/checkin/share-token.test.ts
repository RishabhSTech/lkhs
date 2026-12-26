import { beforeAll, describe, expect, it } from "vitest";
import { isGuestEditToken, looksLikeShareToken, makeGuestEditToken, makeShareToken, readShareToken } from "./share-token";

beforeAll(() => {
  process.env.AUTH_SECRET ??= "vitest-only-auth-secret-not-for-real-use";
});

describe("check-in share tokens", () => {
  it("round-trips a reservation id", () => {
    const token = makeShareToken("cmx3l02e9000708l1ra1sbw8t");
    expect(looksLikeShareToken(token)).toBe(true);
    expect(readShareToken(token)).toBe("cmx3l02e9000708l1ra1sbw8t");
  });

  it("never contains the booking code and isn't mistaken for one", () => {
    expect(looksLikeShareToken("LK-2026K283")).toBe(false);
  });

  it("rejects a token for another booking or a tampered one", () => {
    const token = makeShareToken("cmx3l02e9000708l1ra1sbw8t");
    const [, sig] = token.split(".");
    expect(readShareToken(`cmx3l02e9000708l1ra1sbw8u.${sig}`)).toBeNull();
    expect(readShareToken(`${token}x`)).toBeNull();
    expect(readShareToken(`${token}.extra`)).toBeNull();
    expect(readShareToken("no-dot-here")).toBeNull();
    expect(readShareToken("../etc.abc")).toBeNull();
  });

  it("accepts the older id shape with an underscore", () => {
    expect(readShareToken(makeShareToken("res_abcdefghijklm"))).toBe("res_abcdefghijklm");
  });

  it("edit tokens are tied to one guest", () => {
    const token = makeGuestEditToken("guest_one");
    expect(isGuestEditToken("guest_one", token)).toBe(true);
    expect(isGuestEditToken("guest_two", token)).toBe(false);
    expect(isGuestEditToken("guest_one", null)).toBe(false);
    expect(isGuestEditToken("guest_one", "short")).toBe(false);
  });

  it("a share token can't be used as a guest edit token", () => {
    const share = makeShareToken("guestabcdef1").split(".")[1];
    expect(isGuestEditToken("guestabcdef1", share)).toBe(false);
  });
});
