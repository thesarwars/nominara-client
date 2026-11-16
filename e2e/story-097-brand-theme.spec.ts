import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";

/** A real, valid PNG of the given size (solid colour), for the dimension pre-checks. */
function png(width: number, height: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    t.copy(out, 4);
    out.writeUInt32BE(crc(t), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x55)]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))), chunk("IEND", Buffer.alloc(0))]);
}

async function signInDemo(page: Page) {
  await page.goto("/onboarding/auth?mode=sign_in");
  await page.waitForLoadState("networkidle");
  await page.fill("#otp-email", "demo@nominara.test");
  await page.click("text=Email me a sign-in code");
  await page.fill("#otp-code", "12345678");
  await page.click("button:has-text('Continue')");
  await expect(page.getByRole("heading", { name: "Active projects" })).toBeVisible({ timeout: 60_000 });
}

test("STORY-097 s6/s9: a failing colour is rejected with the measured ratio; an oversize logo is refused naming 256 KB", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/settings/whitelabel");
  const hex = page.getByLabel("Text hex");
  await hex.fill("#eeeeee");
  await page.getByRole("button", { name: "Save theme" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Measured" })).toContainText(/\d\.\d\d:1/);
  await page.getByRole("button", { name: /^Use #/ }).click();
  await expect(hex).toHaveValue("#0f172a");
  await page.getByLabel("Logo file", { exact: true }).setInputFiles({ name: "big.png", mimeType: "image/png", buffer: Buffer.alloc(256 * 1024 + 1) });
  await expect(page.getByRole("alert").filter({ hasText: "256 KB" })).toBeVisible();
});

test("STORY-097 s9/s11: a wrong-size logo or a non-square favicon is refused before upload; a valid favicon and dark logo upload and load from the platform origin", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/settings/whitelabel");
  await page.getByLabel("Logo file", { exact: true }).setInputFiles({ name: "wide.png", mimeType: "image/png", buffer: png(1500, 100) });
  await expect(page.getByRole("alert").filter({ hasText: "1200 × 400" })).toContainText("1500 × 100");
  await page.getByLabel("Favicon file").setInputFiles({ name: "f.png", mimeType: "image/png", buffer: png(64, 32) });
  await expect(page.getByRole("alert").filter({ hasText: "square" })).toBeVisible();
  await page.getByLabel("Favicon file").setInputFiles({ name: "f.png", mimeType: "image/png", buffer: png(64, 64) });
  // exact: the empty slot reads "No favicon uploaded", which a substring match would take for the success toast and let the reload abort the upload
  await expect(page.getByText("Favicon uploaded", { exact: true })).toBeVisible();
  await page.getByLabel("Dark logo file").setInputFiles({ name: "d.png", mimeType: "image/png", buffer: png(300, 100) });
  await expect(page.getByText("Dark logo uploaded", { exact: true })).toBeVisible();
  await page.reload();
  // After a reload the stored images come back from their own slot paths on this origin, with the session cookie.
  for (const slot of ["favicon", "logo_dark"]) {
    const img = page.locator(`img[src$="/assets/${slot}"]`);
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  }
  // The visible control is a styled button, not the browser's own file input.
  await expect(page.getByLabel("Logo file", { exact: true })).toHaveClass(/sr-only/);
});

test("STORY-097 s3/s12/s13: an unsaved custom CSS draft does not restyle the preview, the saved and sanitised value restyles the real portal tree; a save reports what was dropped; a refused save names each construct", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/settings/whitelabel");
  const css = page.getByRole("textbox", { name: "Custom CSS", exact: true });
  const preview = page.locator('[aria-label="Portal preview"]');
  const kpiPadding = () => preview.locator(".nm-kpi").first().evaluate((el) => getComputedStyle(el).paddingLeft);
  const cardDisplay = () => preview.locator(".nm-card").first().evaluate((el) => getComputedStyle(el).display);
  const before = { padding: await kpiPadding(), display: await cardDisplay() };
  expect(before.padding).not.toBe("40px");
  expect(before.display).not.toBe("none");
  await css.fill(".nm-kpi { padding: 40px; } .sidebar { margin: 0; } .nm-card { display: none; }");
  // Before any save: the preview says the draft is not shown, and draws nothing of it. Only the saved, API-sanitised value is ever applied.
  await expect(preview.getByText("Your unsaved CSS is not shown.")).toBeVisible();
  expect(await kpiPadding()).toBe(before.padding);
  expect(await cardDisplay()).toBe(before.display);
  await page.getByRole("button", { name: "Save theme" }).click();
  // After the save the preview draws the saved value: the kept rule applies to the portal's own .nm-kpi, the dropped `display` does not.
  await expect(preview.getByText("Your unsaved CSS is not shown.")).toHaveCount(0);
  await expect.poll(kpiPadding).toBe("40px");
  expect(await cardDisplay()).toBe(before.display);
  const report = page.getByRole("region", { name: /left out of your custom css/i });
  await expect(report).toContainText(".sidebar");
  await expect(report).toContainText("display");
  await css.fill(".nm-card { background: url(https://example.test/x.png); }");
  await page.getByRole("button", { name: "Save theme" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "nothing was saved" })).toContainText("url()");
  await css.fill("");
  await page.getByRole("button", { name: "Save theme" }).click();
  await expect(page.getByText(/nothing was left out/i)).toBeVisible();
  const footer = page.getByRole("textbox", { name: "Email footer", exact: true });
  await footer.fill("<p>Apex Agency</p><script>alert(1)</script>");
  await page.getByRole("button", { name: "Save theme" }).click();
  await expect(page.getByRole("region", { name: /removed from your email footer/i })).toContainText("<script>");
});

test("STORY-097 s2: a second theme can be created and made default, and a share link pinned to it opens in that theme", async ({ page, browser }) => {
  await signInDemo(page);
  const name = `Warm client ${Date.now()}`; // the demo server keeps state across runs of this spec
  await page.goto("/settings/whitelabel");
  await page.getByRole("button", { name: "New theme" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("New theme");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Primary hex").fill("#b45309");
  await page.getByRole("button", { name: "Save theme" }).click();
  await expect(page.getByText("Theme saved")).toBeVisible();
  // One default at a time: the new theme is not it, and the default's own button says why it is disabled.
  await expect(page.getByRole("button", { name: "Make default" })).toBeEnabled();
  await page.getByRole("button", { name: /^Apex default/ }).click();
  await expect(page.getByRole("button", { name: "Make default" })).toBeDisabled();
  await expect(page.getByText("This is the default theme.")).toBeVisible();
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.getByRole("button", { name: "Make default" }).click();
  await expect(page.getByText("Default theme changed")).toBeVisible();
  await page.getByRole("button", { name: /^Apex default/ }).click();
  await page.getByRole("button", { name: "Make default" }).click(); // put the seeded default back: the demo server keeps state across specs
  await expect(page.getByRole("button", { name: /^Apex default/ })).toContainText("default");

  await page.goto("/p/hubspot-crm/reports");
  await page.getByRole("button", { name: "Share link" }).click();
  await page.getByLabel("Theme", { exact: true }).selectOption({ label: name });
  await page.getByPlaceholder("8+ characters").fill("correct-horse");
  await page.getByRole("button", { name: "Create link" }).click();
  const url = await page.getByRole("textbox", { name: "Share link", exact: true }).inputValue();
  const client = await (await browser.newContext()).newPage();
  await client.goto(new URL(url).pathname);
  await client.getByLabel("Password").fill("correct-horse");
  await client.getByRole("button", { name: "View report" }).click();
  await expect(client.getByText("read-only view")).toBeVisible();
  await expect(client.locator("[data-nm-scope]").first()).toHaveAttribute("style", /--pt-primary:\s*#b45309/i);
  await page.goto("/settings/whitelabel");
  // The link row for THIS run's theme, found by its unique name: earlier specs share the demo server's link list, so the first row is not always ours.
  await expect(page.getByRole("row", { name: /client view/ }).filter({ hasText: name })).toHaveCount(1);
});
