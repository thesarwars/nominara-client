import { expect, test } from "@playwright/test";
import { signInDemo } from "./helpers";

/**
 * STORY-090 AC8 — the topic-cluster multi-select on the Overview filter bar: selecting a topic changes the Overview figures (the scorecards and the
 * Growth Map are asked with `topics`), the address carries the choice, and a reload reproduces it. Runs against the demo backend, which honours `topics`
 * the way the API does.
 */
test("STORY-090 AC8: selecting a topic changes the Overview figures and the address carries it", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/hubspot-crm/overview?tf=30d");
  const visibility = page.locator("#visibility");
  await expect(visibility).toBeVisible({ timeout: 60_000 });
  const all = await visibility.innerText();

  await page.getByRole("button", { name: /Topics: all/ }).click();
  await page.getByRole("menuitemcheckbox", { name: /Support quality/ }).click(); // all -> every topic but this one
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/topics=/);
  await expect(async () => expect(await visibility.innerText()).not.toBe(all)).toPass({ timeout: 30_000 });
  const filtered = await visibility.innerText();

  await page.reload();
  await expect(page.getByRole("button", { name: /Topics: 4/ })).toBeVisible({ timeout: 60_000 });
  await expect(async () => expect(await page.locator("#visibility").innerText()).toBe(filtered)).toPass({ timeout: 30_000 });
});

// The demo backend runs in-process (no browser request to observe), so "the panel request carries the topics" is asserted through its effect: the demo
// judges `topics` on the panel exactly as on the scorecards, so a selection the panel does NOT send renders rows, and one it DOES send that the project
// does not know is refused (a 400 on `topics`) into the error state. The request shape itself is a unit assertion (tests/fe4a-wire.test.ts).
test("STORY-090 AC8: the competitor panel request carries the selected topics (an unknown id is refused, a chosen one is served)", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/hubspot-crm/overview?tf=30d");
  await expect(page.locator("#visibility")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /Topics: all/ }).click();
  await page.getByRole("menuitemcheckbox", { name: /Support quality/ }).click();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/topics=/);
  const topics = new URL(page.url()).searchParams.get("topics")!;
  await page.goto(`/p/hubspot-crm/competitors?tf=30d&topics=${encodeURIComponent(topics)}`);
  await expect(page.getByRole("heading", { name: "Competitive position" }).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/unknown topic id/i)).toHaveCount(0);
  await page.goto(`/p/hubspot-crm/competitors?tf=30d&topics=${encodeURIComponent(`${topics},not-a-topic`)}`);
  await expect(page.getByText(/unknown topic id: not-a-topic/i)).toBeVisible({ timeout: 60_000 });
});
