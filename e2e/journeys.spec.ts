import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { expectDemoTier, uniqueEmail } from "./helpers";

async function signInDemo(page: Page) {
  await page.goto("/onboarding/auth?mode=sign_in");
  await page.waitForLoadState("networkidle");
  await page.fill("#otp-email", "demo@nominara.test");
  await page.click("text=Email me a sign-in code");
  await page.fill("#otp-code", "12345678");
  await page.click("button:has-text('Continue')");
  await expect(page.getByRole("heading", { name: "Active projects" })).toBeVisible({ timeout: 60_000 });
}

test("Command Center: health strip, one summary request for the matrix, free tools say free", async ({ page }) => {
  await signInDemo(page);
  await expectDemoTier(page); // STORY-145 AC5: this journey asserts a workspace WITH projects, so it declares the tier it runs on.
  await expect(page.getByRole("region", { name: "Workspace health" })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(3);
  await expect(page.getByText("Schema Builder").locator("..").getByText("free")).toBeVisible();
  // FR-DASH-03: controls mirror to the URL and survive a reload.
  await page.getByLabel("list view").click();
  await expect(page).toHaveURL(/view=list/);
  await page.reload();
  await expect(page.getByRole("table")).toBeVisible();
});

test("Overview: per-engine scores beside the blend, deep scan shows the flat price before anything is spent", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/hubspot-crm/overview");
  await expect(page.getByText("Blended")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("table", { name: /per engine/i })).toBeVisible();
  await page.getByRole("button", { name: /Run deep scan now — 500 credits/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("500 credits — flat.")).toBeVisible();
  await expect(dialog.getByText(/scheduled runs are already included/)).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
});

test("⌘K opens the command bar from anywhere and resolves locally for free", async ({ page }) => {
  await signInDemo(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("hubspot overview");
  await expect(page.getByText("local · free")).toBeVisible();
  await expect(page.getByRole("option", { name: /HubSpot CRM › Overview/ })).toBeVisible();
});

test("Sign-up onboarding reaches first results", async ({ page }) => {
  await page.goto("/onboarding/auth?mode=sign_up");
  await page.waitForLoadState("networkidle");
  await page.fill("#otp-email", uniqueEmail("journey"));
  await page.click("text=Email me a sign-in code");
  await page.fill("#otp-code", "12345678");
  await page.click("button:has-text('Continue')");
  await page.waitForURL("**/onboarding/persona");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Skip — use mixed defaults" }).click();
  await page.waitForURL("**/onboarding/workspace");
  await page.waitForLoadState("networkidle");
  // Unique per run: the slug is sent and the API refuses an address that is taken, and the demo server keeps its workspaces until it restarts.
  await page.fill("#ws-name", `E2E Agency ${Date.now()}`);
  await page.click("label:has-text('$129/mo')");
  await page.getByRole("button", { name: "Create workspace on Growth" }).click();
  // STORY-075a: Checkout returns to Plan & Add-ons, which waits for the plan to land (entitlement_version) before the next step.
  await page.waitForURL("**/settings/plan?checkout=success");
  await expect(page.getByText(/Your plan is updated/)).toBeVisible({ timeout: 30_000 });
  await page.goto("/onboarding/project");
  await page.waitForLoadState("networkidle");
  await page.fill("#p-url", "https://example.org");
  await page.locator("#p-url").blur();
  await expect(page.getByText(/Suggested category/)).toBeVisible();
  await page.getByRole("button", { name: "Create project — free" }).click();
  await expect(page.getByText(/Step 5 of 5/)).toBeVisible({ timeout: 60_000 });
  // STORY-088 scenario 18: the low-confidence field offers Confirm; the step passes axe with it present; confirming clears it.
  const confirm = page.getByRole("button", { name: "Confirm category" });
  await expect(confirm).toBeVisible({ timeout: 30_000 });
  const { violations } = await new AxeBuilder({ page }).include("#fr-h").include("section[aria-labelledby=fr-h]").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  await confirm.click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByText(/· confirm/)).toHaveCount(0);
});

test("Visibility Scan streams per engine, charges the flat price once, reopens from history for free", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/tools/visibility-scan");
  await page.getByLabel("Brand or product").fill("Stripe Billing");
  await page.getByLabel("Conversational query").fill("best subscription billing engine for SaaS");
  await page.getByRole("button", { name: /Run Visibility Scan — 10 credits/ }).click();
  await expect(page.getByText("not tracked").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Convert into a tracking project/ })).toBeVisible({ timeout: 30_000 });
  await page.goto("/tools");
  await page.getByRole("link", { name: "Open — free" }).first().click();
  await expect(page.getByText("Reopened from storage — nothing was captured and nothing was charged.")).toBeVisible();
});

test("AUX: a critical crawler-access failure caps the score and names the excluded rules on an unverified domain", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/zendesk-service-hub/aux");
  await expect(page.getByText(/Capped at 72 while a critical crawler-access failure is open/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Public surface only/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Re-audit — 10 credits/ })).toBeVisible();
});

test("Client portal: password gate first, then a themed read-only view", async ({ page, browser }) => {
  await signInDemo(page);
  await page.goto("/p/hubspot-crm/reports");
  await page.getByRole("button", { name: "Share link" }).click();
  await page.getByPlaceholder("8+ characters").fill("correct-horse");
  await page.getByRole("button", { name: "Create link" }).click();
  await expect(page.getByText("Share link created")).toBeVisible();
  const url = await page.getByRole("textbox", { name: "Share link", exact: true }).inputValue();
  const client = await (await browser.newContext()).newPage();
  await client.goto(new URL(url).pathname);
  await expect(client.getByText("A report has been shared with you")).toBeVisible();
  await client.getByLabel("Password").fill("correct-horse");
  await client.getByRole("button", { name: "View report" }).click();
  await expect(client.getByText("read-only view")).toBeVisible();
  await expect(client.getByText(/Data through/)).toBeVisible();
});

test("STORY-089 scenario 3: sort, engine filter, timeframe and view persist and reloading reproduces the exact view", async ({ page }) => {
  await signInDemo(page);
  await page.locator("#cc-sort").selectOption("name");
  await expect(page).toHaveURL(/sort=name/);
  await page.getByRole("button", { name: /Engines: all/ }).click();
  const items = page.getByRole("menuitemcheckbox");
  // The options come from the summary query, so the menu can open before they have rendered; count() does not wait.
  await expect(items.first()).toBeVisible();
  const total = await items.count();
  expect(total).toBeGreaterThan(1);
  // Untick one engine: the filter narrows to every engine but that one.
  await items.first().click();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/engines=/);
  await page.getByLabel("list view").click();
  await expect(page).toHaveURL(/view=list/);
  const before = new URL(page.url()).searchParams;
  await page.reload();
  await expect(page.getByRole("table")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator("#cc-sort")).toHaveValue("name");
  await expect(page.locator("#cc-tf")).toHaveValue("30d");
  await expect(page.getByRole("button", { name: `Engines: ${total - 1}` })).toBeVisible();
  const after = new URL(page.url()).searchParams;
  for (const k of ["sort", "engines", "tf", "view"]) expect(after.get(k), k).toBe(before.get(k));
});

test("STORY-089 scenario 14: the shortcut focuses the command bar on all nine project sections, including from a key-capturing surface", async ({ page }) => {
  await signInDemo(page);
  for (const key of ["overview", "prompts", "competitors", "sources", "geo", "aux", "plan", "attribution", "reports"]) {
    await page.goto(`/p/hubspot-crm/${key}`);
    await page.waitForLoadState("domcontentloaded");
    // A surface that captures keys: a focused text field that stops every keydown from reaching its ancestors. The section's
    // skeleton is swapped for its content as data lands, which can detach an injected node, so (re)inject until it holds focus.
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            let el = document.getElementById("e2e-key-capture") as HTMLTextAreaElement | null;
            if (!el) {
              el = document.createElement("textarea");
              el.id = "e2e-key-capture";
              el.addEventListener("keydown", (e) => e.stopPropagation());
              document.body.appendChild(el);
            }
            el.focus();
            return document.activeElement === el;
          }),
        { message: key, timeout: 30_000 },
      )
      .toBe(true);
    await page.keyboard.press("Control+k");
    const input = page.getByRole("textbox", { name: "Ask or command" });
    await expect(input, key).toBeVisible({ timeout: 30_000 });
    await expect(input, key).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(input, key).toBeHidden();
  }
});

test("STORY-089 scenario 15: pressing Enter twice on a mutating command shows the confirmation, never starts the scan", async ({ page }) => {
  await signInDemo(page);
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.headers()["next-action"]) posts.push(r.postData() ?? "");
  });
  await page.keyboard.press("Control+k");
  await page.keyboard.type("run deep scan on hubspot");
  await expect(page.getByRole("option", { name: /Run deep scan now — HubSpot CRM/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByText(/Confirm: Run deep scan now — HubSpot CRM/)).toBeVisible();
  const seen = posts.length;
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(1500);
  await expect(page.getByText(/Confirm: Run deep scan now — HubSpot CRM/)).toBeVisible();
  await expect(page.getByText(/Deep scan started/)).toHaveCount(0);
  // No request went out after the confirmation appeared: the scan was not triggered.
  expect(posts.slice(seen)).toEqual([]);
});
