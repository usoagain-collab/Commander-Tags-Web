// Collection, wish list, settings and the scanner screen.
import { admin, e2eUserId } from "../support/admin";
import { expect, needsSignIn, openDeck, test } from "../support/fixtures";

needsSignIn();

test("import cards into the collection", async ({ page }) => {
  await page.goto("/collection");
  await expect(page.getByRole("heading", { level: 1, name: "Collection" })).toBeVisible();
  await page.getByRole("button", { name: /Import/ }).first().click();
  await page.getByLabel("Collection export").fill("2 Sol Ring");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect
    .poll(async () => {
      const { data } = await admin().from("collection_cards").select("quantity, cards(name)").eq("owner_id", e2eUserId());
      return (data ?? [])
        .filter((r) => (r.cards as unknown as { name: string } | null)?.name === "Sol Ring")
        .reduce((n, r) => n + (r.quantity as number), 0);
    })
    .toBe(2);
});

test("wish list and settings pages load for a signed-in user", async ({ page }) => {
  await page.goto("/wishlist");
  await expect(page.getByRole("heading", { level: 1, name: "Wish list" })).toBeVisible();
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
});

test("the scanner screen opens from a deck", async ({ page, deck }) => {
  await openDeck(page, deck);
  await page.getByRole("button", { name: /📷 Scan/ }).click();
  await expect(page.getByText(/Scanning into/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Mainboard" })).toBeVisible();
});
