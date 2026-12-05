// Try the builder without an account: the deck lives in this browser and survives a reload.
import { expect, test } from "../support/fixtures";

test("a guest picks a commander, adds a card, and keeps them after a reload", async ({ page }) => {
  await page.goto("/try");
  const pick = page.getByRole("combobox", { name: "Pick a commander" });
  await pick.fill("Omo, Queen");
  await page.getByRole("option").filter({ hasText: "Omo, Queen of Vesuva" }).first().click();

  const add = page.getByRole("combobox", { name: "Add a card" });
  await expect(add).toBeVisible();
  await add.fill("Sol Ring");
  await page.getByRole("option").filter({ hasText: "Sol Ring" }).first().click();
  // The guest deck is written to local storage just after the edit; reloading sooner would lose it.
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("deckgenome:guest-deck") ?? ""))
    .toContain("Sol Ring");

  await page.reload();
  await page.getByRole("button", { name: /^More/ }).click();
  await page.getByRole("menu").getByText("Export", { exact: true }).click();
  const text = await page.locator("textarea[readonly]").inputValue();
  expect(text).toContain("Omo, Queen of Vesuva");
  expect(text).toContain("Sol Ring");
});
