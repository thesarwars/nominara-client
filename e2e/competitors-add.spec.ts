import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signInDemo } from "./helpers";

// Decision 112(c): a competitor can be added by name without a scan having detected it, and discovery's proposals can be accepted from
// the Competitors page (STORY-044 AC5's confirm path). The demo backend answers as the API does: a duplicate is refused in words.
test("Competitors: add by name, a duplicate is refused plainly, and a discovery suggestion is accepted", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/zendesk-service-hub/competitors");
  const name = `E2E Rival ${Date.now().toString(36)}`;
  await page.getByLabel("Competitor name").fill(name);
  await page.getByLabel("Website (optional)").fill("e2e-rival.example");
  await page.getByRole("button", { name: "Add competitor" }).click();
  await expect(page.getByRole("cell", { name }).first()).toBeVisible({ timeout: 30_000 });

  await page.getByLabel("Competitor name").fill(name);
  await page.getByRole("button", { name: "Add competitor" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "already tracked" })).toHaveText(`${name} is already tracked.`);

  await page.getByRole("button", { name: "Accept Category peer" }).click();
  await expect(page.getByRole("button", { name: "Accept Category peer" })).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByRole("cell", { name: "Category peer" }).first()).toBeVisible();

  // Scoped to the new control: the sort buttons in the table above carry a target-size finding that predates it.
  const { violations } = await new AxeBuilder({ page }).include("[data-testid=add-competitor]").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
});
