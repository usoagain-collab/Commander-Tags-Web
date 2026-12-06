import { describe, expect, it } from "vitest";
import { wantsCheckin } from "./optin";

describe("wantsCheckin", () => {
  it("is off unless asked", () => {
    expect(wantsCheckin(undefined, undefined)).toBe(false);
    expect(wantsCheckin("", { name: "x" })).toBe(false);
    expect(wantsCheckin(undefined, { checkin: "true" })).toBe(false);
  });
  it("takes the cookie or the sign-up metadata", () => {
    expect(wantsCheckin("1", undefined)).toBe(true);
    expect(wantsCheckin(undefined, { checkin: true })).toBe(true);
  });
});
