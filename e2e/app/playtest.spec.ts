// The goldfish playtester: opening hand, keep, next turn.
import { expect, needsSignIn, openDeck, test } from "../support/fixtures";

needsSignIn();

test("playtest deals a hand, keeps it, and moves to turn 2", async ({ page, deck }) => {
  await openDeck(page, deck);
  await page.getByRole("link", { name: /Playtest/ }).click();
  await expect(page).toHaveURL(new RegExp(`/decks/${deck}/playtest`));
  const dialog = page.getByRole("dialog", { name: "Opening hand" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Turn 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Next turn/ }).click();
  await expect(page.getByText("Turn 2", { exact: true })).toBeVisible();
});
