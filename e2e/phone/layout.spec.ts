// Movable panels on a phone (refactor M5b): one column, and Layout chooses which panels show and in what order.
import { removeFromCollection, resetLayouts, seedCollection, tagView } from "../support/admin";
import { expect, needsSignIn, test } from "../support/fixtures";

needsSignIn();
test.describe.configure({ mode: "serial" });
test.beforeEach(resetLayouts);
test.afterEach(resetLayouts);

test("deck page on a phone: Layout reorders the panel tabs", async ({ page, deck }) => {
  await page.goto(`/decks/${deck}`);
  const tabs = page.getByRole("button", { name: /^(Roles|Top tags|My tags)$/ });
  await expect(tabs.first()).toHaveText("Roles");
  const layout = page.getByRole("button", { name: /Layout/ });
  await layout.scrollIntoViewIfNeeded();
  await layout.click();
  await page.getByRole("button", { name: "Move Top tags up" }).click();
  await page.keyboard.press("Escape");
  await expect(tabs.first()).toHaveText("Top tags");
  // Settings save a moment after a change.
  await expect.poll(async () => ((await tagView())["layout:deck"] as { order?: string[] } | undefined)?.order?.[0]).toBe("tags");
  await page.reload();
  await expect(page.getByRole("button", { name: /^(Roles|Top tags|My tags)$/ }).first()).toHaveText("Top tags");
});

test("collection on a phone: Layout hides a panel and Reset brings it back", async ({ page }) => {
  const seeded = await seedCollection(["Counterspell"]);
  try {
    await page.goto("/collection");
    const summary = page.locator('[data-panel="summary"]:visible');
    await expect(summary).toHaveCount(1);
    await page.getByRole("button", { name: /Layout/ }).click();
    await page.getByRole("menu").getByRole("listitem").filter({ hasText: "Summary" }).getByRole("checkbox").uncheck();
    await expect(summary).toHaveCount(0);
    await page.getByRole("button", { name: "Reset layout" }).click();
    await expect(summary).toHaveCount(1);
  } finally {
    await removeFromCollection(seeded);
  }
});
