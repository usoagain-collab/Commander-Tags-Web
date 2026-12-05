import { describe, expect, it } from "vitest";
import { NextResponse } from "next/server";
import { setLookCookies } from "./look-server";
import { cookieValue, decodeLook, encodeLook, hasAuthCookie, HEAD_SCRIPT, readTheme } from "./look";

describe("look cookies", () => {
  it("round-trips name and picture", () => {
    const look = { name: "David ✦ O'Neil; x=1", avatarUrl: "https://x.supabase.co/storage/v1/object/public/avatars/a.webp" };
    expect(decodeLook(encodeLook(look))).toEqual(look);
    expect(decodeLook(encodeLook({ name: null, avatarUrl: null }))).toEqual({ name: null, avatarUrl: null });
  });

  it("reads the cookie the server writes, and old double-encoded ones", () => {
    const look = { theme: "dark" as const, name: "David", avatarUrl: "https://x.supabase.co/a.webp" };
    const res = NextResponse.json({});
    setLookCookies(res, look);
    const header = res.headers.getSetCookie().join("; ");
    expect(decodeLook(cookieValue(header, "dg-look"))).toEqual({ name: "David", avatarUrl: look.avatarUrl });
    expect(decodeLook(encodeURIComponent(encodeLook(look)))).toEqual({ name: "David", avatarUrl: look.avatarUrl });
  });

  it("refuses junk and non-https pictures", () => {
    expect(decodeLook("%%%")).toBeNull();
    expect(decodeLook(null)).toBeNull();
    expect(decodeLook(encodeURIComponent(JSON.stringify({ n: 5, a: "javascript:alert(1)" })))).toEqual({ name: null, avatarUrl: null });
  });

  it("finds the Supabase session cookie, chunked or not", () => {
    expect(hasAuthCookie("a=1; sb-edsjq-auth-token=base64-abc")).toBe(true);
    expect(hasAuthCookie("sb-edsjq-auth-token.0=base64-abc; sb-edsjq-auth-token.1=def")).toBe(true);
    expect(hasAuthCookie("sb-edsjq-auth-token-code-verifier=x")).toBe(false);
    expect(hasAuthCookie("dg-theme=light")).toBe(false);
  });

  it("reads one cookie", () => {
    expect(cookieValue("a=1; dg-theme=light; b=2", "dg-theme")).toBe("light");
    expect(cookieValue("xdg-theme=light", "dg-theme")).toBeNull();
    expect(readTheme("light")).toBe("light");
    expect(readTheme("blue")).toBe("dark");
  });

  it("head script sets theme and signed-in state", () => {
    const attrs: Record<string, string> = {};
    const document = { cookie: "dg-theme=light; sb-ref-auth-token.0=x", documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) } };
    new Function("document", HEAD_SCRIPT)(document);
    expect(attrs).toEqual({ "data-theme": "light", "data-auth": "in" });

    const none: Record<string, string> = {};
    new Function("document", HEAD_SCRIPT)({ cookie: "", documentElement: { setAttribute: (k: string, v: string) => (none[k] = v) } });
    expect(none).toEqual({});
  });
});
