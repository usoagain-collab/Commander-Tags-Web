// Settings for the end-to-end tests, read from the environment (CI secrets, or .env.local on a laptop).
// The Supabase address and publishable key are public (the browser gets them anyway), so they have defaults.
// The service-role key is secret: without it the signed-in tests skip themselves.

export const BASE_URL = (process.env.E2E_BASE_URL || "http://localhost:3000").replace(/\/$/, "");

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://edsjqsnsobmryltrwsca.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_RgemcrS7nZCOEuQUogHICQ_EeG2Fc8c";
export const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

/** Vercel previews sit behind Vercel's own sign-in; this secret lets automated tests through. */
export const VERCEL_BYPASS = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || "";

/** A test account of its own, so tests never touch David's decks or the local test account's. No password. */
export const E2E_EMAIL = "e2e-user@commander-tags.test";

/** Every deck the tests make starts with this, so a leftover is easy to spot and clean up. */
export const DECK_PREFIX = "E2E: ";

export const canSignIn = () => SERVICE_ROLE_KEY !== "";

export const AUTH_FILE = "e2e/.auth/user.json";
export const ANON_FILE = "e2e/.auth/anon.json";
export const USER_FILE = "e2e/.auth/user-id.txt";
