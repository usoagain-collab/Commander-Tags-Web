"use client";

// Keeps the look cookies (src/lib/look/look.ts) in step with the account: once per browser tab while signed in, so a
// theme or picture changed on another device shows up, and at once when the cookie is missing (first visit after
// this change, or a new sign-in). Signed out, it drops the old name and picture. Renders nothing.
import { useEffect } from "react";
import { cookieValue, LOOK_COOKIE } from "@/lib/look/look";
import { clearLook, refreshLook, signedInHint } from "@/lib/look/look-client";

const CHECKED = "dg-look-checked";

export function LookSync() {
  useEffect(() => {
    const hasLook = cookieValue(document.cookie, LOOK_COOKIE) !== null;
    if (!signedInHint()) {
      if (hasLook) clearLook();
      return;
    }
    let checked = false;
    try {
      checked = sessionStorage.getItem(CHECKED) === "1";
      sessionStorage.setItem(CHECKED, "1");
    } catch {}
    if (!hasLook || !checked) void refreshLook();
  }, []);
  return null;
}
