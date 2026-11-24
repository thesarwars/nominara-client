import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Batch 8 onboarding (STORY-088, STORY-195, STORY-045), end to end against the demo backend: the workspace slug and its reserved-address warning, the
 * sentiment-alerts choice carried from the persona step to Settings, prompt generation as a background job, discovery fields as they arrive, and the free
 * retry of a first run that failed completely. A fresh sign-up per test: the demo state is shared and these create workspaces and projects.
 */
async function signUp(page: Page) {
  await page.goto("/onboarding/auth?mode=sign_up");
  await page.waitForLoadState("networkidle");
  await page.fill("#otp-email", `e2e.b8.${Date.now()}.${Math.floor(Math.random() * 1e6)}@acme.test`);
  await page.click("text=Email me a sign-in code");
  await page.fill("#otp-code", "12345678");
  await page.click("button:has-text('Continue')");
  await page.waitForURL("**/onboarding/persona");
  await page.waitForLoadState("networkidle");
}

test("STORY-195 AC2 + AC5: a reserved slug is warned about, the edited slug is used, and a sentiment-alerts 'off' from the persona step reaches Settings", async ({ page }) => {
  await signUp(page);
  const sentiment = page.getByRole("checkbox", { name: /sentiment alerts/i });
  await expect(sentiment).toBeChecked();
  await expect(page.getByText(/only affects you/i)).toBeVisible();
  await sentiment.uncheck();
  await page.getByRole("button", { name: "Skip — use mixed defaults" }).click();
  await page.waitForURL("**/onboarding/workspace");
  await page.waitForLoadState("networkidle");

  await page.fill("#ws-name", "Admin Co");
  await page.fill("#ws-slug", "admin");
  await expect(page.getByText(/“admin” is kept by Nominara/)).toBeVisible();
  await page.click("label:has-text('Free')");
  await expect(page.getByRole("button", { name: "Create workspace", exact: true })).toBeDisabled();
  await page.fill("#ws-slug", `b8-${Date.now()}-team`);
  await expect(page.getByText(/kept by Nominara/)).toHaveCount(0);
  await page.getByRole("button", { name: "Create workspace", exact: true }).click();
  await page.waitForURL("**/tools");

  await page.goto("/settings/preferences");
  const saved = page.getByRole("checkbox", { name: /sentiment alerts/i });
  await expect(saved).not.toBeChecked({ timeout: 30_000 });
  // The checkbox flips optimistically; reload only after the user's own write has landed, or the reload aborts it.
  const written = page.waitForResponse((r) => r.request().method() === "POST" && /,\s*true\]$/.test(r.request().postData() ?? ""));
  await saved.check();
  await expect(saved).toBeChecked();
  await written;
  await page.reload();
  await expect(page.getByRole("checkbox", { name: /sentiment alerts/i })).toBeChecked();
});

test("STORY-195 AC2: a slug that is already taken is refused in words and the form stays usable", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Skip — use mixed defaults" }).click();
  await page.waitForURL("**/onboarding/workspace");
  await page.waitForLoadState("networkidle");
  await page.fill("#ws-name", "Apex Again");
  await page.fill("#ws-slug", "apex-marketing"); // the seeded demo workspace's address
  await page.click("label:has-text('Free')");
  await page.getByRole("button", { name: "Create workspace", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: /“apex-marketing” is already taken/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create workspace", exact: true })).toBeEnabled();
});

test("STORY-045 95(a) + STORY-195 AC6 + AC4: generating state, discovery fields as they arrive, and the free retry of a first run that failed completely", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Skip — use mixed defaults" }).click();
  await page.waitForURL("**/onboarding/workspace");
  await page.waitForLoadState("networkidle");
  // A name unique to this run: the demo server keeps its workspaces (and so their addresses) until it restarts.
  await page.fill("#ws-name", `Degraded ${Date.now()}`);
  await page.click("label:has-text('$129/mo')");
  await page.getByRole("button", { name: "Create workspace on Growth" }).click();
  await page.waitForURL("**/settings/plan?checkout=success");
  await expect(page.getByText(/Your plan is updated/)).toBeVisible({ timeout: 30_000 });
  await page.goto("/onboarding/project");
  await page.waitForLoadState("networkidle");
  await page.fill("#p-url", "https://degraded.example.org");
  await page.locator("#p-url").blur();
  await expect(page.getByText(/Suggested category/)).toBeVisible(); // the suggestions have landed and the layout has settled before the click
  await page.getByRole("button", { name: "Create project — free" }).click();

  // Prompt generation is a background job: the step shows a generating state, not a frozen button, and moves on when the prompts exist.
  await expect(page.getByRole("status").filter({ hasText: /Writing your first prompts/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Step 5 of 5/)).toBeVisible({ timeout: 60_000 });
  // Decision 112(b): a project created with no category covers almost nothing, and the pass says what to add.
  await expect(page.getByText(/question types need more about your brand: add a category/)).toBeVisible();

  // Discovery fields appear as they are written: the brand name before the pass has finished.
  const discovery = page.getByRole("status").filter({ hasText: /Still reading your site/ });
  await expect(page.getByText(/from Organization schema/)).toBeVisible({ timeout: 30_000 });
  await expect(discovery).toContainText(/Still reading your site/);

  // The first run fails completely: say so, offer the free retry, and show its progress once it is started.
  await expect(page.getByRole("heading", { name: /Every engine is unavailable right now/ })).toBeVisible({ timeout: 60_000 });
  const { violations } = await new AxeBuilder({ page }).include("section[aria-labelledby=fr-h]").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  await expect(page.getByText(/free, once, and nothing is charged/)).toBeVisible();
  await page.getByRole("button", { name: "Try again — free" }).click();
  await expect(page.getByRole("progressbar", { name: "First scan progress" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Your first results are in/ })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Try again — free" })).toHaveCount(0);
});

test("STORY-045 95(a): the prompts screen shows a generating state and then the candidates", async ({ page }) => {
  await page.goto("/onboarding/auth?mode=sign_in");
  await page.waitForLoadState("networkidle");
  await page.fill("#otp-email", "demo@nominara.test");
  await page.click("text=Email me a sign-in code");
  await page.fill("#otp-code", "12345678");
  await page.click("button:has-text('Continue')");
  await expect(page.getByRole("heading", { name: "Active projects" })).toBeVisible({ timeout: 60_000 });
  await page.goto("/p/hubspot-crm/prompts");
  await page.getByRole("button", { name: /Generate prompts/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Generate 15 prompts/ }).click();
  await expect(dialog.getByRole("status")).toContainText(/Writing your prompts/);
  await expect(dialog.getByTestId("activation-split")).toBeVisible({ timeout: 30_000 });
  expect(await dialog.getByRole("checkbox").count()).toBe(15);
  // A fully described project covers every archetype, so there is nothing to add.
  await expect(dialog.getByTestId("coverage-hint")).toHaveCount(0);
});

test("STORY-088 FR-ONB-04 (review B8): typing the URL and clicking Create straight away succeeds; the reading status and suggestions never move the button", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Skip — use mixed defaults" }).click();
  await page.waitForURL("**/onboarding/workspace");
  await page.waitForLoadState("networkidle");
  await page.fill("#ws-name", `Immediate ${Date.now()}`);
  await page.click("label:has-text('$129/mo')");
  await page.getByRole("button", { name: "Create workspace on Growth" }).click();
  await page.waitForURL("**/settings/plan?checkout=success");
  await expect(page.getByText(/Your plan is updated/)).toBeVisible({ timeout: 30_000 });
  await page.goto("/onboarding/project");
  await page.waitForLoadState("networkidle");

  const create = page.getByRole("button", { name: "Create project — free" });
  await page.fill("#p-url", "https://immediate.example.org");
  // No wait for the blur or the reading: the mousedown blurs the field, and the press must still land on the same button.
  await create.click();
  // The URL field keeps exactly one hint line whether or not the reading is running.
  await expect(page.locator("#p-url").locator("xpath=../p")).toHaveCount(1);
  await expect(page.getByText(/Step 5 of 5|Writing your first prompts/).first()).toBeVisible({ timeout: 60_000 });
});
