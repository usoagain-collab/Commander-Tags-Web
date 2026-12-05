// Pages anyone can open, signed out. These also prove the site answers at all (layout, middleware, database).
import { expect, test } from "../support/fixtures";

test("home page shows the pitch and a way to start", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1").first()).toBeVisible();
  const start = page.getByRole("link", { name: /Start building/ }).first();
  await expect(start).toBeVisible();
  await start.click();
  // Signed out, Start building opens the builder straight away.
  await expect(page).toHaveURL(/\/try/);
  await expect(page.getByRole("heading", { name: "Who leads this deck?" })).toBeVisible();
});

for (const [path, heading] of [
  ["/guide", "Build your first deck"],
  ["/terms", "Terms"],
  ["/privacy", "Privacy"],
  ["/login", "Sign in"],
] as const) {
  test(`${path} loads`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  });
}

test("an unknown address shows the branded 404", async ({ page }) => {
  const res = await page.goto("/no-such-page-e2e");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "This page isn't here" })).toBeVisible();
});

test("precons list loads and search narrows it", async ({ page }) => {
  await page.goto("/precons");
  await expect(page.getByRole("heading", { level: 1, name: "Commander precons" })).toBeVisible();
  const tiles = page.locator('a[href^="/decks/"]');
  await expect(tiles.first()).toBeVisible({ timeout: 30_000 });
  const before = await tiles.count();
  await page.getByRole("searchbox", { name: "Search precons" }).or(page.getByLabel("Search precons")).first().fill("Atraxa");
  await expect.poll(() => tiles.count()).toBeLessThan(before);
  await expect(tiles.first()).toBeVisible();
});

test("browse public decks loads", async ({ page }) => {
  await page.goto("/browse");
  await expect(page.getByRole("heading", { level: 1, name: "Browse decks" })).toBeVisible();
  await expect(page.getByPlaceholder("Any commander, e.g. Atraxa")).toBeVisible();
});

test("browse reads a search from the address", async ({ page }) => {
  await page.goto("/browse?q=Atraxa&precons=1");
  await expect(page.getByPlaceholder("Any commander, e.g. Atraxa")).toHaveValue("Atraxa");
  await expect(page.getByRole("checkbox", { name: "Include precons" })).toBeChecked();
  await expect(page.locator('[aria-busy="false"] a[href^="/decks/"]').first()).toBeVisible({ timeout: 30_000 });
});
