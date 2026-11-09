import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signInDemo } from "./helpers";

// STORY-083 client (decisions 78a, 82): paste-and-check stays in the browser; Save sends findings only; the URL option is hidden.
test("STORY-083 (78a, 82): a paste check makes no request, Save sends findings only, and there is no URL option", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/tools/schema-builder");
  await page.getByRole("tab", { name: "Check" }).click();
  await expect(page.locator('input[type="url"]')).toHaveCount(0);
  const posts: string[] = [];
  page.on("request", (r) => r.method() !== "GET" && posts.push(r.postData() ?? ""));
  await page.getByLabel(/Paste JSON-LD/).fill(JSON.stringify({ "@context": "https://schema.org", "@type": "Product", name: "StagingOnlyProduct-7731" }));
  await page.getByRole("button", { name: /Check — free/ }).click();
  await expect(page.getByText("Engines can name you but cannot show your price").first()).toBeVisible();
  // The shell issues its own server actions; none of them carries the paste or a finding until Save.
  expect(posts.filter((p) => p.includes("StagingOnlyProduct-7731") || p.includes("AUX-R-"))).toEqual([]);
  await page.getByRole("button", { name: /Save findings — free/ }).click();
  await expect(page.getByText(/only these findings were saved/)).toBeVisible({ timeout: 30_000 });
  const save = posts.filter((p) => p.includes("AUX-R-"));
  expect(save.length).toBeGreaterThan(0);
  expect(posts.join("\n")).not.toContain("StagingOnlyProduct-7731");
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
});
