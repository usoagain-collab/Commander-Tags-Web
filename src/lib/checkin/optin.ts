// Monthly check-in email is opt-in at sign-up (David, Nov 30, 2026). The sign-in card's checkbox leaves this cookie
// for the auth callback, which turns profiles.checkin_emails on and removes it. Email sign-ups also carry the choice in
// user metadata, so a confirmation link opened in another browser still counts.
export const CHECKIN_OPTIN_COOKIE = "checkin_optin";

export function setCheckinOptIn(on: boolean) {
  document.cookie = on
    ? `${CHECKIN_OPTIN_COOKIE}=1; path=/; max-age=86400; samesite=lax; secure`
    : `${CHECKIN_OPTIN_COOKIE}=; path=/; max-age=0; samesite=lax; secure`;
}

/** True when the cookie or the new user's metadata asks for the email. */
export function wantsCheckin(cookie: string | undefined, metadata: Record<string, unknown> | undefined) {
  return cookie === "1" || metadata?.checkin === true;
}
