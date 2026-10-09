import { expect, test } from "@playwright/test";
import { createFreeWorkspace, logSince, logSize, uniqueEmail } from "./helpers";

/**
 * Scenario 3 (NEW-D-9 sandbox part): a new free user buys the Starter credit pack through hosted
 * Stripe Checkout with the 4242 test card, returns, and the credits appear only after the webhook.
 * Needs the owner's `stripe listen --forward-to localhost:4100/v1/webhooks/stripe`.
 * E2E_STRIPE_DRY=1 stops with the card form filled and does NOT pay (selector check only).
 */
test.use({ actionTimeout: 30_000 });
const DRY = process.env.E2E_STRIPE_DRY === "1";

test("NEW-D-9 sandbox: credit pack via hosted Checkout lands in the wallet only after the webhook", async ({ page }) => {
  test.setTimeout(240_000);
  await createFreeWorkspace(page, uniqueEmail("stripe"), "E2E Stripe Co");
  await page.goto("/settings/billing");
  const available = page.getByText("Available").locator("..").locator("p").nth(1);
  await expect(available).toBeVisible();
  const before = Number((await available.innerText()).replace(/[^\d]/g, ""));
  console.log("wallet before:", before);

  const buy = page.getByRole("button", { name: /^Buy Starter/ });
  const label = await buy.getAttribute("aria-label");
  const credits = Number((label ?? "").match(/([\d,]+) credits/)?.[1]?.replace(/,/g, ""));
  console.log("pack:", label);
  const logFrom = logSize();
  await buy.click();
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 60_000 });

  // Hosted Checkout: card, future expiry, any CVC.
  await page.waitForLoadState("domcontentloaded");
  const email = page.locator("#email");
  await email.waitFor({ timeout: 60_000 });
  await email.fill("e2e-stripe@example.com");
  await page.locator("#payment-method-label-card").click({ force: true });
  await page.locator("#cardNumber").waitFor({ timeout: 30_000 });
  await page.locator("#cardNumber").fill("4242424242424242");
  await page.locator("#cardExpiry").fill("12 / 34");
  await page.locator("#cardCvc").fill("123");
  const name = page.locator("#billingName");
  if (await name.isVisible().catch(() => false)) await name.fill("E2E Tester");
  const postal = page.locator("#billingPostalCode");
  if (await postal.isVisible().catch(() => false)) await postal.fill("10001");
  await page.screenshot({ path: "test-results/stripe-form-filled.png", fullPage: true });
  if (DRY) return;

  await page.getByTestId("hosted-payment-submit-button").click();
  await page.waitForURL(/credit_pack=success/, { timeout: 120_000 });

  const status = page.getByRole("status").filter({ hasText: /stripe|added|payment/i });
  await expect(status).toBeVisible();
  // "added" may only appear once the wallet shows the credits, and that is the webhook's doing.
  await expect(status).toContainText(/credits added/i, { timeout: 90_000 });
  await expect(available).toHaveText(new RegExp(`${(before + credits).toLocaleString("en-US")}`), { timeout: 30_000 });
  const after = Number((await available.innerText()).replace(/[^\d]/g, ""));
  expect(after).toBe(before + credits);
  console.log("wallet after:", after, "log lines:\n", logSince(logFrom).split("\n").filter((l) => /stripe|webhook|credit_pack|checkout/i.test(l)).slice(0, 12).join("\n"));
});
