// Movable panels and card size (refactor M5b) on the deck page and the collection, on a desktop screen.
import { admin, e2eUserId, removeFromCollection, resetLayouts, seedCollection, tagView } from "../support/admin";
import { expect, needsSignIn, openDeck, test } from "../support/fixtures";
import type { Page } from "@playwright/test";

needsSignIn();
// One account holds the layouts, so these run one at a time and put everything back afterwards.
test.describe.configure({ mode: "serial" });
test.beforeEach(resetLayouts);
test.afterEach(resetLayouts);

const inPlace = (page: Page, place: string, panel: string) => page.locator(`[data-place="${place}"] [data-panel="${panel}"]`);

async function moveWithMenu(page: Page, title: string, to: string) {
  await page.getByRole("button", { name: `Move or hide ${title}` }).first().click();
  await page.getByRole("menuitemradio", { name: to }).click();
}

test("deck page: a panel moves with its menu, stays moved after a reload, and Reset layout puts it back", async ({ page, deck }) => {
  await openDeck(page, deck);
  await expect(inPlace(page, "left", "roles")).toBeVisible();
  await moveWithMenu(page, "Roles", "Right");
  await expect(inPlace(page, "right", "roles")).toBeVisible();
  await expect.poll(async () => ((await tagView())["layout:deck"] as { place?: Record<string, string> } | undefined)?.place?.roles).toBe("right");

  await page.reload();
  await expect(inPlace(page, "right", "roles")).toBeVisible();

  await page.getByRole("button", { name: /Layout/ }).click();
  await page.getByRole("button", { name: "Reset layout" }).click();
  await expect(inPlace(page, "left", "roles")).toBeVisible();
});

test("deck page: drag a panel below the cards, hide one from Layout, and change the card size", async ({ page, deck }) => {
  await openDeck(page, deck);
  const header = page.locator('[data-panel="tags"] h2').first();
  const box = (await header.boundingBox())!;
  await page.mouse.move(box.x + 8, box.y + 4);
  await page.mouse.down();
  await page.mouse.move(box.x + 40, box.y + 40, { steps: 4 });
  const zone = (await page.locator('[data-drop-place="bottom"]').boundingBox())!;
  await page.mouse.move(zone.x + zone.width / 2, zone.y + zone.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(inPlace(page, "bottom", "tags")).toBeVisible();

  await page.getByRole("button", { name: /Layout/ }).click();
  await page.getByLabel("Where My tags sits").selectOption("hidden");
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-panel="mine"]')).toHaveCount(0);

  // Visual grid is the first view for new accounts; the slider saves when it's let go.
  await page.getByLabel("View").first().selectOption("grid");
  const slider = page.getByRole("slider", { name: "Card size" });
  await slider.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await expect.poll(async () => ((await tagView())["cardSize:deck"] as { grid?: number } | undefined)?.grid).toBe(200);
  await page.reload();
  await expect(page.getByRole("slider", { name: "Card size" })).toHaveValue("200");
});

test("deck page: Follow the mouse puts the preview beside the pointer and moves it with the mouse", async ({ page, deck }) => {
  try {
    await openDeck(page, deck);
    await page.getByLabel("Preview", { exact: true }).first().selectOption("mouse");
    await expect.poll(async () => (await tagView()).previewMode).toBe("mouse");
    // A card in the deck, in a list or a grid ("Open <name>" is on both).
    const card = page.getByTitle("Open Sol Ring", { exact: true }).filter({ visible: true }).first();
    await card.scrollIntoViewIfNeeded();
    const box = (await card.boundingBox())!;
    const preview = page.locator("[data-hover-preview]");
    for (const dx of [10, 40]) {
      const x = box.x + dx;
      const y = box.y + 10;
      await page.mouse.move(x, y, { steps: 3 });
      // TEMP debug
      await page.waitForTimeout(500);
      console.log("DEBUG", JSON.stringify(await page.evaluate(([px, py]) => {
        const el = document.elementFromPoint(px, py);
        const sel = [...document.querySelectorAll("select")].map((s) => s.value);
        return { el: el?.outerHTML.slice(0, 300), inCard: !!el?.closest("[data-preview-card]"), sel, w: innerWidth, h: innerHeight, n: document.querySelectorAll("[data-hover-preview]").length };
      }, [x, y])));
      await expect(preview).toBeVisible();
      // Never on the pointer: wholly to its right or to its left.
      await expect.poll(async () => {
        const p = (await preview.boundingBox())!;
        return p.x > x || p.x + p.width < x;
      }).toBe(true);
    }
    await page.mouse.move(1, 1);
    await expect(preview).toHaveCount(0);
  } finally {
    const tv = await tagView();
    delete tv.previewMode;
    await admin().from("profiles").update({ tag_view: tv }).eq("id", e2eUserId());
  }
});

test.describe("collection", () => {
  let seeded: string[] = [];
  test.beforeEach(async () => {
    seeded = await seedCollection(["Counterspell", "Brainstorm", "Ponder"]);
  });
  test.afterEach(async () => {
    await removeFromCollection(seeded);
  });

  test("collection: Filters moves left and survives a reload; the card preview shows the hovered card", async ({ page }) => {
    await page.goto("/collection");
    await expect(inPlace(page, "top", "filters")).toBeVisible();
    await moveWithMenu(page, "Filters and sort", "Left");
    await expect(inPlace(page, "left", "filters")).toBeVisible();
    // Settings save a moment after a change.
    await expect.poll(async () => ((await tagView())["layout:collection"] as { place?: Record<string, string> } | undefined)?.place?.filters).toBe("left");
    await page.reload();
    await expect(inPlace(page, "left", "filters")).toBeVisible();

    await page.getByRole("button", { name: /Layout/ }).click();
    await page.getByLabel("Where Card preview sits").selectOption("right");
    await page.keyboard.press("Escape");
    await page.getByRole("img", { name: "Brainstorm" }).first().hover();
    await expect(inPlace(page, "right", "preview").getByText("Brainstorm")).toBeVisible();
  });

  test("collection: the card size slider changes Visual grid and is remembered", async ({ page }) => {
    await page.goto("/collection");
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Visual grid" }).click();
    const slider = page.getByRole("slider", { name: "Card size" });
    await slider.focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
    await expect.poll(async () => ((await tagView())["cardSize:collection"] as { grid?: number } | undefined)?.grid).toBe(120);
    await page.reload();
    await expect(page.getByRole("slider", { name: "Card size" })).toHaveValue("120");
  });
});
