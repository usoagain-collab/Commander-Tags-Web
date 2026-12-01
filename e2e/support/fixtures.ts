// Shared test setup. `test` from here is Playwright's, plus:
// - signed-in tests skip themselves when there's no service-role key (see env.ts);
// - `deck`: a fresh seeded Omo deck for this test (deleted afterwards);
// - the "What's this deck about?" question never pops up over a test (it is asked once per deck per device).
import { test as base, expect, type Page } from "@playwright/test";
import { deleteDeck, savedCards, seedDeck, type SavedRow } from "./admin";
import { canSignIn } from "./env";

export { expect };

export const test = base.extend<{ deck: string }>({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        return key.startsWith("plays-asked:") ? "1" : get.call(this, key);
      };
    });
    await use(page);
  },
  deck: async ({}, use, testInfo) => {
    // A plain name: the test's title would put words like "Bracket" or "+ Main" in the hero's rename button,
    // and role-name lookups for those buttons would find the deck name first.
    const id = await seedDeck({ name: `test deck ${testInfo.workerIndex}-${Date.now()}` });
    await use(id);
    await deleteDeck(id);
  },
});

/** Put at the top of a signed-in spec file. */
export function needsSignIn() {
  test.skip(!canSignIn(), "SUPABASE_SERVICE_ROLE_KEY not set");
}

/** Opens a deck page and waits until the editor is ready (the hero's More button is there). */
export async function openDeck(page: Page, id: string) {
  await page.goto(`/decks/${id}`);
  await expect(page.getByRole("button", { name: /^More/ })).toBeVisible();
}

/** Picks an item from the deck page's More menu. */
export async function fromMore(page: Page, item: string | RegExp) {
  await page.getByRole("button", { name: /^More/ }).click();
  await page.getByRole("menu").getByText(item, { exact: typeof item === "string" }).click();
}

/** The deck as the Export panel shows it (Moxfield format), as an independent read of what the editor holds. */
export async function exportedText(page: Page): Promise<string> {
  await fromMore(page, "Export");
  const box = page.locator("textarea[readonly]");
  await expect(box).toBeVisible();
  return box.inputValue();
}

/** Waits until the database holds what the test expects (autosave runs a moment after each edit). */
export async function waitForSaved(deckId: string, check: (rows: SavedRow[]) => boolean, message = "deck saved") {
  await expect.poll(async () => check(await savedCards(deckId)), { message, timeout: 15_000 }).toBe(true);
}

export const has = (rows: SavedRow[], name: string, board = "main") => rows.some((r) => r.name === name && r.board === board);

/** Adds a card through the quick add box and picks the exact name from the list. */
export async function quickAdd(page: Page, name: string) {
  const box = page.getByRole("combobox", { name: "Add a card" });
  await box.fill(name);
  await page.getByRole("option").filter({ hasText: name }).first().click();
}
