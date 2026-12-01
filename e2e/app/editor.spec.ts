// The deck editor's everyday edits: each one must reach the database (autosave) and survive a reload.
import { deckRow } from "../support/admin";
import { DECK_PREFIX } from "../support/env";
import { expect, exportedText, fromMore, has, needsSignIn, openDeck, quickAdd, test, waitForSaved } from "../support/fixtures";

needsSignIn();

test("quick add puts a card in the mainboard and saves it", async ({ page, deck }) => {
  await openDeck(page, deck);
  await quickAdd(page, "Mystic Remora");
  await waitForSaved(deck, (rows) => has(rows, "Mystic Remora"));
  await page.reload();
  expect(await exportedText(page)).toContain("Mystic Remora");
});

test("Ctrl+Z undoes an add and Ctrl+Y redoes it", async ({ page, deck }) => {
  await openDeck(page, deck);
  await quickAdd(page, "Mystic Remora");
  await waitForSaved(deck, (rows) => has(rows, "Mystic Remora"));
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Control+z");
  await waitForSaved(deck, (rows) => !has(rows, "Mystic Remora"), "undo saved");
  await page.keyboard.press("Control+y");
  await waitForSaved(deck, (rows) => has(rows, "Mystic Remora"), "redo saved");
});

test("import a pasted list into the deck", async ({ page, deck }) => {
  await openDeck(page, deck);
  await fromMore(page, "Import a list");
  await page.getByPlaceholder(/^Commander\n1 Meren/).fill("1 Mystic Remora\n1 Explore\n\nMaybeboard\n1 Fact or Fiction");
  await page.getByRole("button", { name: "Check list" }).click();
  await page.getByRole("button", { name: "Add cards" }).click();
  await waitForSaved(deck, (rows) => has(rows, "Mystic Remora") && has(rows, "Explore") && has(rows, "Fact or Fiction", "maybe"));
});

test("export lists the commander and the cards", async ({ page, deck }) => {
  await openDeck(page, deck);
  const text = await exportedText(page);
  expect(text).toContain("Omo, Queen of Vesuva");
  expect(text).toContain("Sol Ring");
  expect(text).toMatch(/10 Forest/);
  await page.getByRole("tab", { name: /MTGO/ }).click();
  expect(await page.locator("textarea[readonly]").inputValue()).toContain("Sol Ring");
});

test("the card sheet opens on a card and removes it", async ({ page, deck }) => {
  await openDeck(page, deck);
  await page.getByRole("img", { name: "Rhystic Study" }).first().click();
  const sheet = page.getByRole("dialog", { name: "Rhystic Study" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: /Remove from deck/ }).click();
  // Rhystic Study fills Card advantage, which the seeded deck is short on, so the editor asks first.
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await waitForSaved(deck, (rows) => !has(rows, "Rhystic Study"));
});

test("rename the deck from its page", async ({ page, deck }) => {
  await openDeck(page, deck);
  await page.getByRole("button", { name: /\(rename\)/ }).click();
  const name = `${DECK_PREFIX}renamed ${Date.now()}`;
  await page.getByLabel("Deck name").fill(name);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => (await deckRow(deck)).name).toBe(name);
});
