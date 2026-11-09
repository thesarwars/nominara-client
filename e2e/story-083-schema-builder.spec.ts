import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signInDemo } from "./helpers";

// STORY-083 client (decisions 78a, 82): paste-and-check stays in the browser; Save sends findings only; the URL option is shown again and is asynchronous.
test("STORY-083 (78a, 82): a paste check makes no request and Save sends findings only, with the URL option beside it", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/tools/schema-builder");
  await page.getByRole("tab", { name: "Check" }).click();
  await expect(page.locator('input[type="url"]')).toHaveCount(1);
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

test("STORY-083 AC5 (82): a URL check starts free, shows it is checking, then the findings with their position and the truncation in words", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/tools/schema-builder");
  await page.getByRole("tab", { name: "Check" }).click();
  await page.getByLabel(/Page URL/).fill("https://acme.example.com/pricing");
  await page.getByRole("button", { name: /Check page — free/ }).click();
  await expect(page.getByText(/Checking the page/)).toBeVisible();
  await expect(page.getByText(/Engines can name you but cannot show your price/).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/line 14, column 7/)).toBeVisible();
  await expect(page.getByText(/cut at the size limit/)).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
});

test("STORY-083 AC5 (82): a truncated page and an unreachable page are each said in plain words", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/tools/schema-builder");
  await page.getByRole("tab", { name: "Check" }).click();
  await page.getByLabel(/Page URL/).fill("https://truncated.example.com/");
  await page.getByRole("button", { name: /Check page — free/ }).click();
  await expect(page.getByText(/cut at the size limit/)).toBeVisible({ timeout: 30_000 });
  await page.getByLabel(/Page URL/).fill("https://unreachable.example.com/");
  await page.getByRole("button", { name: /Check page — free/ }).click();
  await expect(page.getByText(/The page could not be reached/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/does not mean the page is fine/)).toBeVisible();
});
