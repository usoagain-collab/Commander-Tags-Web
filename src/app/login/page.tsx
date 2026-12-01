// Sign in, or Start building with ?mode=signup (the home button). A static page: the card reads the address itself
// (login-panel.tsx), so this page is built once and served from Vercel's edge (refactor M2, Dec 1, 2026).
import { Suspense } from "react";
import { devLoginEnabled } from "@/lib/dev-login";
import { safeNext } from "@/lib/safe-next";
import { LoginFromUrl, LoginPanel } from "./login-panel";

export const metadata = { title: "Sign in · Deck Genome" };

export default function LoginPage() {
  const devLogin = devLoginEnabled();
  return (
    <Suspense fallback={<LoginPanel next={safeNext(null)} signup={false} error={false} devLogin={devLogin} />}>
      <LoginFromUrl devLogin={devLogin} />
    </Suspense>
  );
}
