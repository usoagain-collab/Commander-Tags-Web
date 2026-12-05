// Runs once before the browser tests. Two jobs:
// 1. Vercel previews: trade the automation bypass secret for Vercel's bypass cookie, so pages load.
// 2. Signed-in tests: make sure the e2e account exists, sign it in without Discord, Google or a password
//    (the service-role key makes a one-time sign-in token, the same way /auth/dev-login does), and save the
//    resulting Supabase session cookies for the tests to reuse.
import { mkdirSync, writeFileSync } from "node:fs";
import { request } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { admin, cleanUpAccount } from "./admin";
import { ANON_FILE, AUTH_FILE, BASE_URL, canSignIn, E2E_EMAIL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, USER_FILE, VERCEL_BYPASS } from "./env";

type Cookie = {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite: "Lax" | "Strict" | "None";
};

async function bypassCookies(): Promise<Cookie[]> {
  if (!VERCEL_BYPASS) return [];
  const ctx = await request.newContext({
    extraHTTPHeaders: { "x-vercel-protection-bypass": VERCEL_BYPASS, "x-vercel-set-bypass-cookie": "true" },
  });
  const res = await ctx.get(`${BASE_URL}/guide`, { maxRedirects: 0 });
  const state = await ctx.storageState();
  await ctx.dispose();
  if (!state.cookies.length) throw new Error(`Vercel bypass cookie not set (status ${res.status()}). Check VERCEL_AUTOMATION_BYPASS_SECRET.`);
  return state.cookies as Cookie[];
}

async function signInCookies(): Promise<{ cookies: Cookie[]; userId: string }> {
  const db = admin();
  const created = await db.auth.admin.createUser({ email: E2E_EMAIL, email_confirm: true });
  if (created.error && created.error.code !== "email_exists") throw new Error(`Couldn't make the e2e account: ${created.error.message}`);

  const link = await db.auth.admin.generateLink({ type: "magiclink", email: E2E_EMAIL });
  if (link.error) throw new Error(`Couldn't make a sign-in link: ${link.error.message}`);
  const userId = link.data.user.id;

  // The same cookie-writing client the site uses, pointed at a plain Map, so the cookie names and chunking match.
  const jar = new Map<string, string>();
  const ssr = createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => list.forEach((c) => (c.value ? jar.set(c.name, c.value) : jar.delete(c.name))),
    },
  });
  const { error } = await ssr.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: "magiclink" });
  if (error) throw new Error(`Couldn't sign in the e2e account: ${error.message}`);
  for (let i = 0; i < 50 && !jar.size; i++) await new Promise((r) => setTimeout(r, 100));
  if (!jar.size) throw new Error("Signed in, but no session cookie was written");

  const url = new URL(BASE_URL);
  const cookies = [...jar].map(([name, value]) => ({
    name,
    value,
    domain: url.hostname,
    path: "/",
    expires: Math.floor(Date.now() / 1000) + 60 * 60 * 24,
    httpOnly: false,
    secure: url.protocol === "https:",
    sameSite: "Lax" as const,
  }));
  return { cookies, userId };
}

export default async function globalSetup() {
  mkdirSync("e2e/.auth", { recursive: true });
  const bypass = await bypassCookies();
  writeFileSync(ANON_FILE, JSON.stringify({ cookies: bypass, origins: [] }));

  if (!canSignIn()) {
    writeFileSync(AUTH_FILE, JSON.stringify({ cookies: bypass, origins: [] }));
    writeFileSync(USER_FILE, "");
    console.log("SUPABASE_SERVICE_ROLE_KEY not set: signed-in tests will be skipped.");
    return;
  }

  const { cookies, userId } = await signInCookies();
  writeFileSync(AUTH_FILE, JSON.stringify({ cookies: [...bypass, ...cookies], origins: [] }));
  writeFileSync(USER_FILE, userId);

  // A clean slate, and no welcome tour: it would sit on top of whatever a test clicks.
  await cleanUpAccount(userId);
  // View settings start from the same place every run (a test that switches views can't leak into the next run).
  await admin().from("profiles").update({ display_name: "E2E tester", tag_view: { tourSeen: true } }).eq("id", userId);
}
