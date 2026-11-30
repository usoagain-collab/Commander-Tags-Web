// Phones: the deck page and the touch playtester work at phone size.
import { expect, needsSignIn, test } from "../support/fixtures";

needsSignIn();

test("the deck page works on a phone", async ({ page, deck }) => {
  await page.goto(`/decks/${deck}`);
  await expect(page.getByRole("combobox", { name: "Add a card" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^More/ })).toBeVisible();
  // No sideways scrolling on a phone.
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide).toBeLessThanOrEqual(1);
});

test("the phone playtester deals and keeps a hand", async ({ page, deck }) => {
  await page.goto(`/decks/${deck}/playtest`);
  const dialog = page.getByRole("dialog", { name: "Opening hand" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: /Next turn/ })).toBeVisible();
});
