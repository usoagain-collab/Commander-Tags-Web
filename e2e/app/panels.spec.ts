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

// Public deck cache (Dec 4, 2026): signed-out visitors get a copy cached at the edge. An edit must show up for
// them, and making the deck private must hide it, without waiting for the hourly rebuild.
test("a signed-out visitor's cached copy follows edits and going private", async ({ page, deck, browser }) => {
  await openDeck(page, deck);
  await page.getByRole("button", { name: /Share/ }).click();
  await page.getByRole("radio", { name: /^Public/ }).click();
  await expect.poll(async () => (await deckRow(deck)).visibility).toBe("public");
  await openDeck(page, deck);

  const visitor = await browser.newContext({ storageState: "e2e/.auth/anon.json" });
  try {
    const p = await visitor.newPage();
    await p.goto(`/decks/${deck}`);
    await expect(p.getByText("Omo, Queen of Vesuva").first()).toBeVisible();
    await expect(p.getByText("Mystic Remora")).toHaveCount(0);

    await quickAdd(page, "Mystic Remora");
    await waitForSaved(deck, (rows) => has(rows, "Mystic Remora"));
    await expect
      .poll(
        async () => {
          await p.reload();
          return p.getByText("Mystic Remora").count();
        },
        { timeout: 30_000, intervals: [2_000] },
      )
      .toBeGreaterThan(0);

    await page.getByRole("button", { name: /Share/ }).click();
    await page.getByRole("radio", { name: /^Private/ }).click();
    await expect.poll(async () => (await deckRow(deck)).visibility).toBe("private");
    await expect
      .poll(
        async () => {
          await p.reload();
          return p.getByRole("heading", { name: "This deck isn't shared" }).count();
        },
        { timeout: 30_000, intervals: [2_000] },
      )
      .toBe(1);
  } finally {
    await visitor.close();
  }
});
