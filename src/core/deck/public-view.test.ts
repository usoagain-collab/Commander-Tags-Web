import { describe, expect, it } from "vitest";
import { isSignInCookie, publicViewPath, publicViewRewrite } from "./public-view";

const ID = "c8c3ab81-c78d-4163-882f-fb73ee54d8b7";

describe("publicViewRewrite", () => {
  it("sends signed-out visitors of a deck page to the cached view", () => {
    expect(publicViewRewrite(`/decks/${ID}`, [])).toBe(`/decks/${ID}/view`);
    expect(publicViewRewrite(`/decks/${ID}/`, ["dg-theme", "dg-look"])).toBe(`/decks/${ID}/view`);
    expect(publicViewRewrite(`/decks/${ID.toUpperCase()}`, [])).toBe(`/decks/${ID}/view`);
    expect(publicViewRewrite(`/decks/${ID}/playtest`, [])).toBe(`/decks/${ID}/playtest/view`);
    expect(publicViewRewrite(`/decks/${ID}/playtest`, ["sb-abc-auth-token"])).toBeNull();
  });

  it("keeps anyone with a sign-in cookie on the per-visitor page", () => {
    expect(publicViewRewrite(`/decks/${ID}`, ["sb-abc-auth-token"])).toBeNull();
    expect(publicViewRewrite(`/decks/${ID}`, ["sb-abc-auth-token.0", "sb-abc-auth-token.1"])).toBeNull();
    expect(publicViewRewrite(`/decks/${ID}`, ["sb-abc-auth-token-code-verifier"])).toBeNull();
  });

  it("leaves every other page alone", () => {
    for (const path of ["/decks", `/decks/${ID}/playtest/view`, `/decks/${ID}/view`, `/decks/${ID}/table`, "/decks/not-a-uuid", `/x/decks/${ID}`]) {
      expect(publicViewRewrite(path, [])).toBeNull();
    }
  });
});

describe("helpers", () => {
  it("names sign-in cookies and the view path", () => {
    expect(isSignInCookie("sb-edsj-auth-token")).toBe(true);
    expect(isSignInCookie("dg-look")).toBe(false);
    expect(isSignInCookie("sb-other")).toBe(false);
    expect(publicViewPath(ID.toUpperCase())).toBe(`/decks/${ID}/view`);
  });
});
