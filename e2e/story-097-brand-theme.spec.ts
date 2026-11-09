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
  await expect(page.getByText("Favicon uploaded")).toBeVisible();
  await page.getByLabel("Dark logo file").setInputFiles({ name: "d.png", mimeType: "image/png", buffer: png(300, 100) });
  await expect(page.getByText("Dark logo uploaded")).toBeVisible();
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
