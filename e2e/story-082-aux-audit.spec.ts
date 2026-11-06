import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signInDemo } from "./helpers";

// STORY-082 client, scenarios 1, 3, 5, 6, 9, 10 (FR-TL-03): site files are free and framed as AI agent access; the full audit states its band price with
// site files and patches included, labels the unverified score partial, and names the excluded rules with their weight. The demo backend plays the worker.
test("STORY-082 scenarios 1, 3: site files is free and reports what each AI agent may do", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/tools/aux-audit");
  await page.getByLabel("URL", { exact: true }).fill("https://www.zendesk.com");
  await page.getByRole("button", { name: /Site files only — free/ }).click();
  await expect(page.getByRole("list", { name: "AI agents" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("list", { name: "AI agents" }).getByRole("listitem").filter({ hasText: "GPTBot" })).toContainText("blocked");
  await expect(page.getByText("not tracked", { exact: true })).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  // A repeat on the same host is answered from the per-host cache.
  await page.getByRole("button", { name: /Site files only — free/ }).click();
  await expect(page.getByText(/Served from the per-host cache/)).toBeVisible({ timeout: 30_000 });
});

test("STORY-082 scenarios 5, 6, 9, 10: the full audit is priced per band, labels the unverified score partial and names the excluded rules", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/tools/aux-audit");
  await page.getByLabel("URL", { exact: true }).fill("https://www.acme-unverified.example");
  const full = page.getByRole("button", { name: /Full audit — 10 credits · up to 25 pages/ });
  await expect(full).toBeVisible();
  await expect(page.getByText(/Every copy-ready patch is included — 0 credits/)).toBeVisible();
  await full.click();
  await expect(page.getByText("partial score", { exact: true })).toBeVisible({ timeout: 30_000 });
  const rules = page.getByRole("region", { name: "Rules not run" });
  await expect(rules).toContainText("points");
  await expect(rules).toContainText(/of the 100 points/);
  await expect(page.getByText(/Charged 10 credits — up to 25 pages; site files included, not billed separately/)).toBeVisible();
});
