// @vitest-environment node
import { describe, expect, it } from "vitest";
import { GET } from "@/app/robots.txt/route.portal";

/** STORY-098 AC "excluded from search engines by header and by the portal host's robots file": the header is proxy.portal.ts; this is the file. */
describe("STORY-098: the portal host's robots.txt", () => {
  it("STORY-098 AC robots: every crawler is disallowed from every path, and no sitemap is advertised", async () => {
    const res = GET();
    expect(res.headers.get("content-type")).toMatch(/^text\/plain/);
    const text = await res.text();
    expect(text.split("\n").filter(Boolean)).toEqual(["User-Agent: *", "Disallow: /"]);
  });
});
