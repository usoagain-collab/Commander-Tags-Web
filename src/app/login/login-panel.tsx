"use client";

// The sign-in card. The page around it is built once and served from the edge (refactor M2, Dec 1, 2026), so the
// address's ?next, ?error and ?mode are read here in the browser, and a visitor who is already signed in is sent
// on from here instead of by the server.
import { CheckinOptIn } from "./checkin-optin";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { browserApi } from "@/api/browser";
import { signedInHint } from "@/lib/look/look-client";
import { safeNext } from "@/lib/safe-next";
import { SignInButtons } from "./sign-in-buttons";
import { EmailSignIn } from "./email-sign-in";

export function LoginFromUrl({ devLogin }: { devLogin: boolean }) {
  const params = useSearchParams();
  const router = useRouter();
  const target = safeNext(params.get("next"));
  const signup = params.get("mode") === "signup";

  useEffect(() => {
    if (signup) document.title = "Create an account · Deck Genome";
  }, [signup]);

  useEffect(() => {
    if (!signedInHint()) return;
    let live = true;
    // getSession refreshes an old token and clears a dead one, so a stale cookie can't bounce between pages.
    void browserApi()
      .auth.session()
      .then(({ data }) => {
        if (live && data.session) router.replace(target);
      });
    return () => {
      live = false;
    };
  }, [router, target]);

  return <LoginPanel next={target} signup={signup} error={!!params.get("error")} devLogin={devLogin} />;
}

export function LoginPanel({ next, signup, error, devLogin }: { next: string; signup: boolean; error: boolean; devLogin: boolean }) {
  return (
    <main className="mx-auto max-w-md px-4 py-12 sm:py-20">
      <div className="panel relative overflow-hidden p-6 sm:p-8">
      <div aria-hidden className="absolute inset-0 bg-gradient-to-br from-accent/15 to-transparent" />
      <div className="relative">
      <h1 className="display text-3xl">{signup ? "Start building" : "Sign in"}</h1>
      <p className="mt-2 mb-6 opacity-85">
        {signup ? "Make a free account to save decks, share links with friends, and pick up on any device." : "Welcome back. Your decks are waiting."}
      </p>
      {error && (
        <p className="mb-4 rounded-md bg-red-500/10 px-3 py-2 text-sm text-red-400">
          Sign-in didn&apos;t complete. Please try again.
        </p>
      )}
      {signup && <CheckinOptIn />}
      <SignInButtons next={next} />
      <p className="mt-3 text-xs opacity-75">
        We only use your name, email and picture from Discord or Google. We never post for you or see your password.
      </p>
      <div className="my-5 flex items-center gap-3 text-xs opacity-60">
        <span className="h-px flex-1 bg-foreground/20" /> or with email <span className="h-px flex-1 bg-foreground/20" />
      </div>
      <EmailSignIn next={next} startMode={signup ? "signup" : "signin"} />
      {devLogin && (
        <a
          href={`/auth/dev-login?next=${encodeURIComponent(next)}`}
          className="mt-3 block rounded-md border border-dashed border-foreground/30 px-4 py-2.5 text-center font-medium hover:bg-foreground/5"
        >
          Test account (local only)
        </a>
      )}
      </div>
      </div>
      <p className="mt-4 text-center text-xs opacity-70">
        <Link href="/privacy" className="underline">Privacy</Link> · <Link href="/terms" className="underline">Terms</Link>
      </p>
    </main>
  );
}
