import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signInDemo } from "./helpers";

// STORY-081 client, scenarios 4, 7, 12 (FR-TL-02): the screen accepts the run, polls the stored run, and renders each detection with the
// excerpt that named it, "No source cited" where the answer cited none, and the stated scope. The demo backend plays the worker.
test("STORY-081 scenarios 4, 7, 12: Competitor Finder shows evidenced rows, the scope, a labelled no-source row, and converts with the names pre-filled", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/tools/competitor-finder");
  await page.getByLabel(/Your site/).fill("https://www.hubspot.com");
  await page.getByRole("button", { name: /Find competitors — 1 credit/ }).click();
  await expect(page.getByText(/Asking /).first()).toBeVisible();
  const rows = page.getByRole("list", { name: "Detected entities" }).getByRole("listitem");
  await expect(rows.first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/One engine, one query, one moment/).first()).toBeVisible();
  await expect(page.getByText("No source cited")).toHaveCount(1);
  await expect(page.getByText(/evidenced by /).first()).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  await page.getByRole("button", { name: /Convert into a tracking project/ }).click();
  await expect(page.getByRole("dialog").getByLabel(/^Competitors/)).not.toHaveValue("");
});
