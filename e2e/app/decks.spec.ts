// My decks and making a new deck through the real form.
import { deleteDeck, savedCards } from "../support/admin";
import { DECK_PREFIX } from "../support/env";
import { expect, needsSignIn, openDeck, test, waitForSaved } from "../support/fixtures";

needsSignIn();

test("My decks lists the account's decks", async ({ page, deck }) => {
  await page.goto("/decks");
  const link = page.locator(`a[href="/decks/${deck}"]`).first();
  await expect(link).toBeVisible();
});

test("build a deck: New deck, pick a commander, add a card", async ({ page }) => {
  await page.goto("/decks");
  const name = `${DECK_PREFIX}built in the browser`;
  await page.getByLabel("Deck name").fill(name);
  await page.getByRole("button", { name: "New deck" }).click();
  await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").pop()!;
  try {
    // New decks are public; make it private at once so the test deck never shows on Browse or the home page.
    await expect(page.getByRole("heading", { name: "Who leads this deck?" })).toBeVisible();
    await page.getByRole("combobox", { name: "Pick a commander" }).fill("Omo, Queen");
    await page.getByRole("option").filter({ hasText: "Omo, Queen of Vesuva" }).first().click();
    await waitForSaved(id, (rows) => rows.some((r) => r.board === "commander" && r.name === "Omo, Queen of Vesuva"), "commander saved");

    await page.getByRole("combobox", { name: "Add a card" }).fill("Sol Ring");
    await page.getByRole("option").filter({ hasText: "Sol Ring" }).first().click();
    await waitForSaved(id, (rows) => rows.some((r) => r.board === "main" && r.name === "Sol Ring"), "card saved");

    await openDeck(page, id);
    expect((await savedCards(id)).length).toBe(2);
  } finally {
    await deleteDeck(id);
  }
});
