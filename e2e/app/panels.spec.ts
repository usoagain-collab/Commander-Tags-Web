// The deck page's big screens open and show their content: Stats, Bracket, History, Share.
import { expect, fromMore, needsSignIn, openDeck, quickAdd, test, waitForSaved, has } from "../support/fixtures";
import { deckRow } from "../support/admin";

needsSignIn();

test("Stats shows the mana curve and deck health", async ({ page, deck }) => {
  await openDeck(page, deck);
  await fromMore(page, "Stats");
  await expect(page.getByText("Mana curve", { exact: true })).toBeVisible();
  await expect(page.getByText("Deck health", { exact: true })).toBeVisible();
});

test("the bracket badge opens the Bracket screen", async ({ page, deck }) => {
  await openDeck(page, deck);
  await page.getByRole("button", { name: /^Bracket/ }).first().click();
  await expect(page.getByText("Brackets are a rough guide")).toBeVisible();
});

test("History's timeline lists an edit just made", async ({ page, deck }) => {
  await openDeck(page, deck);
  await quickAdd(page, "Mystic Remora");
  await waitForSaved(deck, (rows) => has(rows, "Mystic Remora"));
  await fromMore(page, "History");
  await expect(page.getByRole("button", { name: "Timeline" }).or(page.getByRole("tab", { name: "Timeline" })).first()).toBeVisible();
  await expect(page.getByText("Mystic Remora").last()).toBeVisible();
});

test("sharing by link lets a signed-out visitor open the deck read-only", async ({ page, deck, browser }) => {
  await openDeck(page, deck);
  await page.getByRole("button", { name: /Share/ }).click();
  await page.getByRole("radio", { name: /Anyone with the link/ }).click();
  await expect.poll(async () => (await deckRow(deck)).visibility).toBe("unlisted");

  const visitor = await browser.newContext({ storageState: "e2e/.auth/anon.json" });
  try {
    const p = await visitor.newPage();
    await p.goto(`/decks/${deck}`);
    await expect(p.getByText("Omo, Queen of Vesuva").first()).toBeVisible();
    await expect(p.getByRole("button", { name: /Copy to my decks/ })).toBeVisible();
    await expect(p.getByRole("combobox", { name: "Add a card" })).toHaveCount(0);
  } finally {
    await visitor.close();
  }
});
