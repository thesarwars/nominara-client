import { beforeEach, describe, expect, it, vi } from "vitest";

// STORY-085 AC14 (execute needs the parse id AND the confirmed-credits header): runs the REAL lib/api/command against a recording client.
type Init = { params?: { header?: Record<string, string> }; body?: unknown };
const post = vi.fn(async (_path: string, _init?: Init) => ({ data: { data: { outcome: "open_screen" } }, response: new Response(null, { status: 200 }) }));
const get = vi.fn(async (_path: string) => ({ data: { data: { entities: [], limit_per_kind: 200, truncated: {} } }, response: new Response(null, { status: 200 }) }));
vi.mock("@/lib/api/transport", async (orig) => ({ ...(await orig<object>()), client: async () => ({ POST: post, GET: get }) }));

import * as command from "@/lib/api/command";

const body = { parse_id: "22222222-2222-4222-8222-222222222222", action_id: "run_deep_scan" };

describe("STORY-085 AC14 · the execute request", () => {
  beforeEach(() => {
    post.mockClear();
    get.mockClear();
  });

  it("STORY-085 AC14: a priced execute sends the parse id in the body and both guard headers, the figure being the one shown", async () => {
    await command.executeCommand(body, 500);
    const [path, init] = post.mock.calls[0]!;
    expect(path).toBe("/v1/command/execute");
    expect(init!.body).toEqual(body);
    expect(init!.params!.header!["X-Nominara-Confirmed-Credits"]).toBe("500");
    expect(init!.params!.header!["Idempotency-Key"]).toMatch(/^command-execute-/);
  });

  it("STORY-085 AC14: a free execute sends no confirmed figure, and two executes never share an idempotency key", async () => {
    await command.executeCommand(body, null);
    await command.executeCommand(body, 0);
    const [a, b] = post.mock.calls.map((c) => c[1]!.params!.header!);
    expect(a!["X-Nominara-Confirmed-Credits"]).toBeUndefined();
    expect(b!["X-Nominara-Confirmed-Credits"]).toBeUndefined();
    expect(a!["Idempotency-Key"]).not.toBe(b!["Idempotency-Key"]);
  });

  it("STORY-085 AC3: the entity index is a GET of the served route", async () => {
    await command.getCommandEntities();
    expect(get).toHaveBeenCalledWith("/v1/command/entities");
  });
});
