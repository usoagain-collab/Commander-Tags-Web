// Runs once after the browser tests: removes every deck, collection row and wish list row the e2e account made.
import { readFileSync } from "node:fs";
import { cleanUpAccount } from "./admin";
import { canSignIn, USER_FILE } from "./env";

export default async function globalTeardown() {
  if (!canSignIn()) return;
  const userId = readFileSync(USER_FILE, "utf8").trim();
  if (userId) await cleanUpAccount(userId);
}
