import { beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-046 / STORY-018: runs the REAL lib/api wrappers against a recording client. */
const post = vi.fn(async (_path: string, _init?: { headers?: Record<string, string>; body?: unknown }) => ({ data: { data: {} }, response: new Response(null, { status: 200 }) }));
const patch = vi.fn(async (_path: string, _init?: { headers?: Record<string, string>; body?: unknown }) => ({ data: { data: {} }, response: new Response(null, { status: 200 }) }));
vi.mock("@/lib/api/transport", async (orig) => ({
  ...(await orig<object>()),
  client: async () => ({ POST: post, PATCH: patch }),
  params: (path: object) => ({ params: { path } }),
}));

import * as prompts from "@/lib/api/prompts";
import * as settings from "@/lib/api/settings";

const HEADER = "X-Nominara-Confirmed-Credits";
beforeEach(() => {
  post.mockClear();
  patch.mockClear();
});

describe("STORY-046: activation wrappers", () => {
  it("STORY-046 AC-preview: previewPromptActivation posts {prompt_ids} to the preview route and sends no guard header", async () => {
    await prompts.previewPromptActivation("p1", ["a", "b"]);
    const [path, init] = post.mock.calls[0]!;
    expect(path).toBe("/v1/projects/{id}/prompts/activate/preview");
    expect(init!.body).toEqual({ prompt_ids: ["a", "b"] });
    expect(init!.headers?.[HEADER]).toBeUndefined();
  });

  it("STORY-046 AC-header: activatePrompts sends the previewed figure verbatim when it is above 0", async () => {
    await prompts.activatePrompts("p1", ["a", "b"], 7);
    const [path, init] = post.mock.calls[0]!;
    expect(path).toBe("/v1/projects/{id}/prompts/activate");
    expect(init!.headers![HEADER]).toBe("7");
    expect(init!.headers!["Idempotency-Key"]).toMatch(/^prompts-activate-/);
  });

  it("STORY-046 AC-free: a free activation (0) or no figure sends no guard header", async () => {
    await prompts.activatePrompts("p1", ["a"], 0);
    await prompts.activatePrompts("p1", ["a"]);
    for (const c of post.mock.calls) expect(Object.keys(c[1]!.headers!)).not.toContain(HEADER);
  });

  it("STORY-046 AC-patch: updatePrompt sends the figure only when given and above 0", async () => {
    await prompts.updatePrompt("x", { status: "active" }, 3);
    await prompts.updatePrompt("x", { status: "active" }, 0);
    await prompts.updatePrompt("x", { is_priority: true });
    expect(patch.mock.calls[0]![1]!.headers![HEADER]).toBe("3");
    expect(patch.mock.calls[1]![1]!.headers![HEADER]).toBeUndefined();
    expect(patch.mock.calls[2]![1]!.headers![HEADER]).toBeUndefined();
  });
});

describe("STORY-018: revokeOtherSessions", () => {
  it("STORY-018 AC-wire: POST /v1/me/sessions/revoke-others with no body", async () => {
    await settings.revokeOtherSessions();
    const [path, init] = post.mock.calls[0]!;
    expect(path).toBe("/v1/me/sessions/revoke-others");
    expect(init).toBeUndefined();
  });
});

describe("STORY-021: transferOwnership", () => {
  it("STORY-021 AC-wire: POST /transfer-ownership with {recipient_id} only (never to_user_id), on the typed client", async () => {
    await settings.transferOwnership("w1", "u2");
    const [path, init] = post.mock.calls[0]!;
    expect(path).toBe("/v1/workspaces/{id}/transfer-ownership");
    expect(init!.body).toEqual({ recipient_id: "u2" });
  });
});
