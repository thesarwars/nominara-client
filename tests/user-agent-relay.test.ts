// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { relayableUserAgent, relayForwardedFor, USER_AGENT_HEADER } from "@/lib/api/forwarded-for";

/**
 * STORY-096 AC4: the API stores the caller's User-Agent per session. Every server-side hop from this app relays the BROWSER's, or the API
 * would parse this server's own and every session would read "Unknown device".
 */
describe("User-Agent relay", () => {
  it("relays the browser's User-Agent on a wrapped send, with the chain, and never invents one", async () => {
    const send = vi.fn(async (_r: Request) => new Response(null));
    await relayForwardedFor(send, "203.0.113.9", "Mozilla/5.0 Safari/605.1.15")(new Request("http://api.test/x", { headers: { "user-agent": "node" } }));
    const sent = send.mock.calls[0]![0];
    expect(sent.headers.get("user-agent")).toBe("Mozilla/5.0 Safari/605.1.15");
    expect(sent.headers.get("x-forwarded-for")).toBe("203.0.113.9");
    const bare = vi.fn(async (_r: Request) => new Response(null));
    await relayForwardedFor(bare, null, null)(new Request("http://api.test/x"));
    expect(bare.mock.calls[0]![0].headers.get("x-forwarded-for")).toBeNull();
    expect(relayableUserAgent("  ")).toBeNull();
    expect(USER_AGENT_HEADER).toBe("user-agent");
  });

  it("forwardedHeaders (the header set every server-side call is built from) carries the arrived User-Agent", async () => {
    vi.resetModules();
    vi.doMock("next/headers", () => ({
      cookies: async () => ({ getAll: () => [], get: () => undefined }),
      headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9", "user-agent": "Mozilla/5.0 Firefox/130.0" }),
    }));
    const { forwardedHeaders } = await import("@/lib/api/transport");
    expect(await forwardedHeaders()).toMatchObject({ "x-forwarded-for": "203.0.113.9", "user-agent": "Mozilla/5.0 Firefox/130.0" });
    vi.doUnmock("next/headers");
  });

  it("every relayForwardedFor call in the app passes the User-Agent (a third argument), so none can forget it", () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        if (n === "node_modules" || n.startsWith(".") || n === "tests" || n === "e2e") continue;
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(n) && !p.endsWith("lib/api/forwarded-for.ts")) files.push(p);
      }
    };
    for (const d of ["app", "lib", "components"]) walk(d);
    files.push("proxy.ts");
    let calls = 0;
    const bad: string[] = [];
    for (const f of files) {
      const sf = ts.createSourceFile(f, readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true);
      const visit = (n: ts.Node) => {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "relayForwardedFor") {
          calls++;
          if (n.arguments.length < 3) bad.push(f);
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
    expect(calls).toBeGreaterThanOrEqual(6);
    expect(bad).toEqual([]);
  });
});
