// Sharing rules, signed out: a private deck stays private.
import { seedDeck, deleteDeck } from "../support/admin";
import { canSignIn } from "../support/env";
import { expect, test } from "../support/fixtures";

test("a private deck's link shows 'not shared' to a signed-out visitor", async ({ page }) => {
  test.skip(!canSignIn(), "SUPABASE_SERVICE_ROLE_KEY not set");
  const id = await seedDeck({ name: "private check", visibility: "private" });
  try {
    await page.goto(`/decks/${id}`);
    await expect(page.getByRole("heading", { name: "This deck isn't shared" })).toBeVisible();
    await expect(page.getByText("Omo, Queen of Vesuva")).toHaveCount(0);
  } finally {
    await deleteDeck(id);
  }
});
