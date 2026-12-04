// Finding cards: Suggest (the database's heaviest query) and Scryfall search, each adding a card.
import { expect, has, needsSignIn, openDeck, test, waitForSaved } from "../support/fixtures";

needsSignIn();

test("Suggest shows picks for the deck and + Main adds one", async ({ page, deck }) => {
  await openDeck(page, deck);
  await page.getByRole("button", { name: /^Suggest( cards)?$/ }).click();
  const add = page.getByRole("button", { name: "+ Main", exact: true }).first();
  // The first Suggest after a quiet spell can take several seconds on the free database.
  await expect(add).toBeVisible({ timeout: 45_000 });
  const title = (await add.getAttribute("title")) ?? "";
  const name = title.replace(/^Add /, "").replace(/ to the mainboard$/, "");
  expect(name.length).toBeGreaterThan(0);
  await add.click();
  await waitForSaved(deck, (rows) => has(rows, name));
});

test("Search finds a card by name and + Maybe adds it", async ({ page, deck }) => {
  await openDeck(page, deck);
  await page.getByRole("button", { name: /^Search$/ }).click();
  const box = page.getByRole("textbox", { name: "Search all cards" }).or(page.getByRole("combobox", { name: "Search all cards" })).first();
  await box.fill("Mystic Remora");
  await box.press("Enter");
  const maybe = page.getByRole("button", { name: "+ Maybe" }).and(page.locator('[title="Add Mystic Remora to the maybeboard"]'));
  await expect(maybe).toBeVisible({ timeout: 30_000 });
  await maybe.click();
  await waitForSaved(deck, (rows) => has(rows, "Mystic Remora", "maybe"));
});
