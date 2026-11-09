import { expect, test } from "@playwright/test";
import { signInDemo } from "./helpers";

// STORY-085 on the demo backend (which serves the same three command routes): execute from the bar, open-screen prefill, the 60 ms measure.

test("STORY-085 scenario 1 (measure): keystroke to first render <= 60 ms", async ({ page }) => {
  await signInDemo(page);
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("textbox", { name: "Ask or command" })).toBeFocused();
  // Arm the probe first (awaited), so the keystroke cannot beat it; then read what it recorded.
  await page.evaluate(() => {
    const w = window as unknown as { keystrokeMs?: number };
    const el = document.querySelector<HTMLInputElement>('input[aria-label="Ask or command"]')!;
    const list = document.querySelector('[role="listbox"][aria-label="Results"]')!;
    let t0 = 0;
    el.addEventListener("keydown", () => (t0 = performance.now()), { once: true, capture: true });
    new MutationObserver((_m, o) => {
      if (t0 === 0) return; // a change before the keystroke is not the keystroke's render
      o.disconnect();
      w.keystrokeMs = performance.now() - t0;
    }).observe(list, { childList: true, subtree: true });
  });
  await page.keyboard.type("h");
  await page.waitForFunction(() => (window as unknown as { keystrokeMs?: number }).keystrokeMs !== undefined);
  const measured = await page.evaluate(() => (window as unknown as { keystrokeMs: number }).keystrokeMs);
  expect(measured).toBeLessThanOrEqual(60);
});

test("STORY-085 AC14: create a task executes from the bar through the execute endpoint and the task lands on the Action Plan", async ({ page }) => {
  await signInDemo(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("create a task to write the e2e comparison page");
  const option = page.getByRole("option", { name: /Create task — HubSpot CRM/ });
  await expect(option.getByText("free")).toBeVisible();
  await option.click();
  await expect(page.getByText(/Confirm: Create task/)).toBeVisible();
  await page.getByRole("button", { name: /Confirm — free/ }).click();
  await expect(page.getByText("Task created — HubSpot CRM")).toBeVisible();
  await page.goto("/p/hubspot-crm/plan");
  await expect(page.getByText("write the e2e comparison page").first()).toBeVisible();
});

test("STORY-085: a tool run opens its screen from the bar, with the project in the query", async ({ page }) => {
  await signInDemo(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("run a visibility scan on hubspot crm");
  await page.getByRole("option", { name: /Run a visibility scan — HubSpot CRM/ }).click();
  await expect(page).toHaveURL(/\/tools\/visibility-scan\?project_name=HubSpot\+CRM&project_id=/);
  // Prefilled means the field holds it, not only that the address says so.
  await expect(page.getByLabel("Brand or product")).toHaveValue("HubSpot CRM");
});

test("STORY-085 decision 78(c): invite opens Team with the email and role already in the form", async ({ page }) => {
  await signInDemo(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("invite jo@example.com as viewer");
  await page.getByRole("option", { name: /Invite jo@example.com/ }).click();
  await expect(page).toHaveURL(/\/settings\/team\?email=jo%40example\.com&role=viewer/);
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue("jo@example.com");
  await expect(page.getByRole("combobox", { name: "Role", exact: true })).toHaveValue("viewer");
});

test("STORY-085 scenario 2: typing a known command makes no command request until an action is chosen", async ({ page }) => {
  await signInDemo(page);
  const seen: string[] = [];
  page.on("request", (r) => r.url().includes("/v1/command/") && !r.url().includes("/entities") && seen.push(r.url()));
  await page.keyboard.press("Control+k");
  await page.keyboard.type("run deep scan on hubspot");
  await expect(page.getByText("local · free")).toBeVisible();
  expect(seen).toEqual([]);
});
