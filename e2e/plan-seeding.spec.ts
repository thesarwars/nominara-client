import { expect, test } from "@playwright/test";
import { signInDemo } from "./helpers";

/**
 * STORY-055 (owner decision 30): a seeding task is completed with the URL of the post, which is verified later. Runs on the demo
 * backend, which mimics the API's rules (lib/demo/routes/plan.ts). Uses zendesk-service-hub, whose plan no other spec touches (its two authority tasks are the two tests' tasks).
 */
test("STORY-055: completing a seeding task asks for the post URL, refuses a bad one, shows 'Verifying your post…', then the task is done", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/zendesk-service-hub/plan?type=authority");
  // The served task row does not say it is a seeding task; the API answers the first "Mark done" with the 400 that asks for the URL.
  const row = page.getByRole("listitem").filter({ hasText: "authority" }).first();
  const domain = "reddit.com"; // the demo's playbook domain for this task (lib/demo/tasks.ts)
  await row.getByRole("button").first().click();

  const drawer = page.getByRole("dialog");
  await drawer.getByRole("button", { name: "Mark done" }).click();
  const field = drawer.getByLabel("Link to your post");
  await expect(field).toBeVisible();

  // Pre-validated in the browser: nothing is sent for an address that is not a web address.
  await field.fill("not a link");
  await drawer.getByRole("button", { name: "Submit for verification" }).click();
  await expect(drawer.getByRole("alert")).toContainText("https://");

  // The API refuses a private target; the words are plain.
  await field.fill("http://192.168.0.1/post");
  await drawer.getByRole("button", { name: "Submit for verification" }).click();
  await expect(drawer.getByRole("alert")).toContainText("isn't a public web page");

  // A good address moves the task to In review and shows the pending state.
  await field.fill(`https://${domain}/r/x/comments/1`);
  await drawer.getByRole("button", { name: "Submit for verification" }).click();
  await expect(drawer.getByText("Verifying your post…")).toBeVisible();
  await expect(drawer.getByText("In review", { exact: true })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Mark done" })).toHaveCount(0);

  // The check finishes on its own (the list re-reads while a post is pending) and the task is done.
  await expect(drawer.getByText("Your post was verified.")).toBeVisible({ timeout: 30_000 });
  await expect(drawer.getByText("Done", { exact: true })).toBeVisible();
});

test("STORY-055: a post on the wrong site fails with a stated reason and offers 'Submit another URL'", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/zendesk-service-hub/plan?type=authority&status=todo");
  const row = page.getByRole("listitem").filter({ hasText: "authority" }).first();
  await row.getByRole("button").first().click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("button", { name: "Mark done" }).click();
  await drawer.getByLabel("Link to your post").fill("https://elsewhere.example/post");
  await drawer.getByRole("button", { name: "Submit for verification" }).click();
  await expect(drawer.getByText("We couldn't verify your post")).toBeVisible({ timeout: 30_000 });
  await expect(drawer.getByText("That link isn't on the site this task is about.")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Submit another URL" })).toBeVisible();
});
