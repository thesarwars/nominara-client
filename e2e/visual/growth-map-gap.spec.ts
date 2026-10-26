import { expect, test } from "@playwright/test";
import { signInDemo } from "../helpers";

/**
 * STORY-087 scenario 16 / Charts AC5: a data gap is a dashed, annotated segment and is NEVER bridged.
 *
 * Why this reads the canvas instead of calling toHaveScreenshot: the demo backend derives every point from the calendar day
 * (lib/demo/data.ts seeds on the timestamp), so a pixel baseline would differ tomorrow. The gap's SHAPE is what carries the
 * meaning and that shape is the same every day (a gemini-only 90-day view has a two-day gap), so the test asserts the shape on
 * the drawn pixels: a dashed marker inside the gap band, and no brand-colour line through it.
 */
type Rgb = [number, number, number];

test.describe("STORY-087 scenario 16: the Growth Map draws a data gap as a dashed segment", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("STORY-087 scenario 16: dashed warning marker across the gap, nothing solid bridging it", async ({ page }) => {
    await signInDemo(page);
    await page.goto("/p/hubspot-crm/overview?tf=90d&engines=gemini");
    const canvas = page.locator(".uplot canvas").first();
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 30_000 });
    // the gap is annotated in text for assistive technology and sighted users alike
    await expect(page.getByText(/Shown as a gap, not filled in/).first()).toBeVisible();
    await page.waitForTimeout(500);

    const result = await page.evaluate(() => {
      const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
      const parse = (v: string): Rgb => {
        const el = document.createElement("i");
        el.style.color = v;
        document.body.appendChild(el);
        const m = getComputedStyle(el).color.match(/\d+/g)!.map(Number);
        el.remove();
        return [m[0]!, m[1]!, m[2]!];
      };
      const c = document.querySelector(".uplot canvas") as HTMLCanvasElement;
      const { data, width, height } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
      return { data: Array.from(data), width, height, band: parse(css("--n-warn-bg")), brand: parse(css("--n-ramp-1")) };
    });
    const { data, width, height } = result;
    const dist = (i: number, want: Rgb) => Math.abs(data[i]! - want[0]) + Math.abs(data[i + 1]! - want[1]) + Math.abs(data[i + 2]! - want[2]);
    // 1. the gap band (the annotation fill) marks where the gap is. Inside it no series has a measurement, so every dark pixel is the marker.
    const bandCols: number[] = [];
    for (let x = 0; x < width; x++) {
      let n = 0;
      for (let y = 0; y < height; y++) if (dist((y * width + x) * 4, result.band) < 12) n++;
      if (n > height / 4) bandCols.push(x);
    }
    expect(bandCols.length, "the gap band is drawn").toBeGreaterThan(4);
    const [x0, x1] = [bandCols[0]! + 1, bandCols.at(-1)! - 1];
    const marker: boolean[] = [];
    let brandInGap = 0;
    for (let x = x0; x <= x1; x++) {
      let dark = false;
      for (let y = 0; y < height; y++) {
        const i = (y * width + x) * 4;
        if (data[i + 3]! > 200 && data[i]! + data[i + 1]! + data[i + 2]! < 450) dark = true;
        if (dist(i, result.brand) < 60) brandInGap++;
      }
      marker.push(dark);
    }
    expect(marker.some(Boolean), "a marker is drawn across the gap").toBe(true);
    const dashes = marker.map((m) => (m ? "1" : "0")).join("").match(/1+/g) ?? [];
    expect(dashes.length, "the marker is dashed: separate dashes with space between, not one solid stroke").toBeGreaterThanOrEqual(2);
    expect(brandInGap, "no brand-coloured line is drawn through the gap").toBe(0);
  });
});
