import { expect, test } from "@playwright/test";
import { createFreeWorkspace, uniqueEmail } from "./helpers";

/**
 * STORY-145 AC3 end to end: a finished signup on the free tier lands on a screen that renders something, and the tools on it run on the API.
 *
 * SKIPPED, by owner decision (batch 12): this needs a test API stack (a seeded nominara-api that mails OTP codes and creates workspaces), the same
 * requirement as STORY-153's api-stack spec. The demo suite cannot stand in for it: the demo seeds a Business owner. Un-skip when the test stack is
 * available (docs/runbooks/local-and-demo.md section 3a, `pnpm test:e2e:api-mode`). The unit coverage that stands in meanwhile is
 * tests/story-145-free-landing.test.tsx and tests/story-095-catalog.test.tsx.
 */
test.describe("STORY-145 AC3: a free signup lands on a dashboard that renders", () => {
  test.skip(true, "needs a test API stack (same as STORY-153); see the note above");

  test("STORY-145 AC3 / STORY-146 AC6: a new free workspace lands on the tools launcher with every tool on the API's catalog and no demo-data badge", async ({ page }) => {
    await createFreeWorkspace(page, uniqueEmail("free"), "Free Signup Co");
    await expect(page).toHaveURL(/\/tools$/);
    const tools = page.getByRole("region", { name: "Tools" });
    await expect(tools.getByText("Visibility Scan")).toBeVisible();
    await expect(tools.getByText("Schema Builder")).toBeVisible();
    await expect(page.getByText("Track a brand over time")).toBeVisible();
    await expect(page.getByText("Demo data")).toHaveCount(0);
    const catalog = await page.evaluate(async () => (await fetch("/v1/tools")).status);
    expect(catalog).toBe(200);
  });
});
