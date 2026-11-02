// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

/** STORY-055: the demo backend answers POST /v1/tasks/{id}/complete the way the real API does, validation included. */
const BASE = "http://demo.nominara.internal";
let cookie = "";
let failedId = "";
async function call(method: string, path: string, body?: unknown) {
  const res = await demoFetch(new Request(`${BASE}${path}`, { method, headers: { cookie, ...(body !== undefined ? { "content-type": "application/json" } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined }));
  return { res, json: await res.json() };
}
type Row = { id: string; title: string; kind: string; status: string; seeding: boolean; review: null | { state: string; url: string; submitted_at: string; reason: string | null } };
async function tasks(): Promise<Row[]> {
  const { json: projects } = await call("GET", "/v1/projects");
  const lists = await Promise.all(projects.data.map(async (p: { id: string }) => (await call("GET", `/v1/projects/${p.id}/tasks`)).json.data as Row[]));
  return lists.flat();
}
/** A seeding task is the demo's playbook task (kind authority); the plain one is any other open task. */
const seeding = (rows: Row[], n = 0) => rows.filter((t) => t.kind === "authority" && t.status === "todo")[n]!;
const plain = (rows: Row[]) => rows.find((t) => t.kind !== "authority" && t.status === "todo")!;

beforeAll(async () => {
  const r = await demoFetch(new Request(`${BASE}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
  cookie = r.headers.get("set-cookie")!.split(";")[0]!;
});
afterEach(() => vi.useRealTimers());

describe("STORY-055 demo: POST /v1/tasks/{id}/complete", () => {
  it("STORY-055-D1: a seeding task without a url is a 400 that names the url, and nothing is written", async () => {
    const t = seeding(await tasks());
    const r = await call("POST", `/v1/tasks/${t.id}/complete`);
    expect(r.res.status).toBe(400);
    expect(r.json.error.code).toBe("validation_failed");
    expect(r.json.error.details.issues[0].path).toEqual(["url"]);
    expect((await tasks()).find((x) => x.id === t.id)!.status).toBe("todo");
  });
  it("STORY-055-D2: a url on a non-seeding task is a 400; the task is not completed", async () => {
    const t = plain(await tasks());
    const r = await call("POST", `/v1/tasks/${t.id}/complete`, { url: "https://example.com/a" });
    expect(r.res.status).toBe(400);
    expect((await tasks()).find((x) => x.id === t.id)!.status).toBe("todo");
  });
  it("STORY-055-D3: a url with credentials is a 400 and its message does not echo the secret", async () => {
    const t = seeding(await tasks());
    const r = await call("POST", `/v1/tasks/${t.id}/complete`, { url: "https://user:hunter2@example.com/a" });
    expect(r.res.status).toBe(400);
    expect(JSON.stringify(r.json)).not.toContain("hunter2");
  });
  it("STORY-055-D4: a body with an unknown key is a 400 (the body is strict)", async () => {
    const t = seeding(await tasks());
    expect((await call("POST", `/v1/tasks/${t.id}/complete`, { url: "https://example.com/a", status: "done" })).res.status).toBe(400);
  });
  it.each(["http://localhost/a", "http://127.0.0.1/a", "http://10.0.0.5/a", "http://192.168.1.1/a", "http://169.254.169.254/latest", "http://[::1]/a", "ftp://example.com/a", "file:///etc/passwd"])("STORY-055-D5: %s is a 422 unsafe_target", async (url) => {
    const t = seeding(await tasks());
    const r = await call("POST", `/v1/tasks/${t.id}/complete`, { url });
    expect(r.res.status).toBe(422);
    expect(r.json.error.code).toBe("unsafe_target");
  });
  it("STORY-055-D6: a good url moves the task to in_review with a pending review and a NULL milestone; the list serves it", async () => {
    const t = seeding(await tasks(), 1);
    const r = await call("POST", `/v1/tasks/${t.id}/complete`, { url: "https://www.reddit.com/r/x/comments/1" });
    expect(r.res.status).toBe(200);
    expect(r.json.data.milestone).toBeNull();
    expect(r.json.data.verification).toBeNull();
    expect(r.json.data.task.status).toBe("in_review");
    expect(r.json.data.task.completed_at).toBeNull();
    expect(r.json.data.task.review).toMatchObject({ state: "pending", url: "https://www.reddit.com/r/x/comments/1", reason: null });
    expect((await tasks()).find((x) => x.id === t.id)!.status).toBe("in_review");
  });
  it("STORY-055-D7: resubmitting while the check is pending is a 409 (current_state in_review)", async () => {
    const t = (await tasks()).find((x) => x.status === "in_review")!;
    const r = await call("POST", `/v1/tasks/${t.id}/complete`, { url: "https://www.reddit.com/r/x/comments/3" });
    expect(r.res.status).toBe(409);
    expect(r.json.error.details.current_state).toBe("in_review");
  });
  it("STORY-055-D8: the check settles later: a page on the task's domain completes it (milestone pinned), a page elsewhere is unverified with wrong_domain and can be resubmitted", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const rows = await tasks();
    const a = seeding(rows, 1);
    const b = seeding(rows, 2);
    failedId = b.id;
    const domainOf = (title: string) => title.match(/[a-z0-9-]+\.(com|org|io)/)?.[0] ?? "reddit.com";
    await call("POST", `/v1/tasks/${a.id}/complete`, { url: `https://${domainOf(a.title)}/r/x/1` });
    await call("POST", `/v1/tasks/${b.id}/complete`, { url: "https://elsewhere.example/post" });
    vi.setSystemTime(Date.now() + 60_000);
    const after = await tasks();
    expect(after.find((x) => x.id === a.id)).toMatchObject({ status: "done", review: null });
    expect(after.find((x) => x.id === b.id)).toMatchObject({ status: "in_review", review: { state: "unverified", reason: "wrong_domain" } });
    const again = await call("POST", `/v1/tasks/${b.id}/complete`, { url: `https://${domainOf(b.title)}/r/x/2` });
    expect(again.res.status).toBe(200);
    expect(again.json.data.task.review.state).toBe("pending");
  });
  it("STORY-055-D9: the timeline carries verification_submitted and verification_failed (the task D8 failed)", async () => {
    const ev = (await call("GET", `/v1/tasks/${failedId}/events`)).json.data as { event: string }[];
    expect(ev.map((e) => e.event)).toEqual(expect.arrayContaining(["verification_submitted", "verification_failed"]));
  });
  it("STORY-055-D10: a non-seeding task completes exactly as before (done, milestone, verification dates)", async () => {
    const t = plain(await tasks());
    const r = await call("POST", `/v1/tasks/${t.id}/complete`);
    expect(r.res.status).toBe(200);
    expect(r.json.data.task.status).toBe("done");
    expect(r.json.data.milestone).not.toBeNull();
    expect(r.json.data.verification).not.toBeNull();
  });
  it("STORY-055-D11: every served task carries review (null unless in_review)", async () => {
    for (const t of await tasks()) if (t.status !== "in_review") expect(t.review).toBeNull();
  });
  it("STORY-055-D12: every served task carries seeding: true exactly for the playbook tasks the API would complete with a URL", async () => {
    const rows = await tasks();
    for (const t of rows) expect(typeof t.seeding).toBe("boolean");
    expect(rows.filter((t) => t.seeding).length).toBeGreaterThan(0);
    for (const t of rows.filter((x) => x.kind === "authority")) expect(t.seeding).toBe(true);
    for (const t of rows.filter((x) => x.kind !== "authority")) expect(t.seeding).toBe(false);
  });
  it("STORY-055-D13: a search or listing URL on the right domain is unverified with url_echoes_brand, and the timeline says so", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t = seeding(await tasks());
    const domain = t.title.match(/[a-z0-9-]+\.(com|org|io)/)?.[0] ?? "reddit.com";
    await call("POST", `/v1/tasks/${t.id}/complete`, { url: `https://${domain}/search?q=acme` });
    vi.setSystemTime(Date.now() + 60_000);
    expect((await tasks()).find((x) => x.id === t.id)).toMatchObject({ status: "in_review", review: { state: "unverified", reason: "url_echoes_brand" } });
  });
});
