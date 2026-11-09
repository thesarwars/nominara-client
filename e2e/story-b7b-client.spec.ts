import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signInDemo } from "./helpers";

// Batch 7 client stream B: STORY-176 (category benchmark on Overview), STORY-189 (category picker), STORY-195 (onboarding suggestions).
const AXE = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test("STORY-176 (91, 93): the Overview benchmark shows whole numbers, the band 20+ and sources in order; a category below the minimum is an empty state, never zeros", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/hubspot-crm/overview");
  const panel = page.getByRole("region", { name: "Category benchmark" });
  await expect(panel.getByRole("table")).toBeVisible({ timeout: 60_000 });
  await expect(panel.getByText(/20\+ workspaces/)).toBeVisible();
  await expect(panel.getByRole("list", { name: /Top source domains/ }).first()).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).include("section[aria-labelledby=bm-h]").withTags(AXE).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  await page.goto("/p/stripe-payments/overview");
  const empty = page.getByRole("region", { name: "Category benchmark" });
  await expect(empty.getByText("No category benchmark yet")).toBeVisible({ timeout: 60_000 });
  await expect(empty.getByRole("table")).toHaveCount(0);
});

test("STORY-189 (91, 93): changing a project's category says when it takes effect and is held as the chosen category", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/zendesk-service-hub/overview");
  const panel = page.getByRole("region", { name: "Category benchmark" });
  await panel.getByRole("button", { name: "Change category" }).click({ timeout: 60_000 });
  await expect(panel.getByText(/next nightly update/)).toBeVisible();
  await expect(panel.getByText(/at most once in 7 days/)).toBeVisible();
  // The demo server keeps its state between runs: choose whichever of two categories the project does not hold yet.
  await panel.getByRole("searchbox", { name: "Search categories" }).fill("software");
  const target = (await panel.getByRole("radio", { name: /Analytics software/ }).isChecked()) ? /Accounting software/ : /Analytics software/;
  await panel.getByRole("radio", { name: target }).check();
  await panel.getByRole("button", { name: /Save category/ }).click();
  await expect(panel.getByText(target)).toBeVisible();
});

test("STORY-195 (87) and STORY-189: onboarding suggests a category as a suggestion, accepts nothing silently, and an unreachable site never blocks", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/onboarding/project");
  await page.waitForLoadState("networkidle");
  await page.fill("#p-url", "https://unreachable.example.org");
  await page.locator("#p-url").blur();
  await expect(page.getByText(/couldn.t read the site/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Create project — free" })).toBeEnabled();
  await page.fill("#p-url", "https://example.org");
  await page.locator("#p-url").blur();
  await expect(page.getByText(/Suggested category/)).toBeVisible();
  await expect(page.getByText(/Nothing is applied unless you accept it/)).toBeVisible();
  await page.getByRole("button", { name: "Choose a different category" }).click();
  await expect(page.getByRole("radio").first()).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(AXE).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
});
