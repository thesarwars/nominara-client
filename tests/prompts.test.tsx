import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HighlightedText } from "@/components/prompts/HighlightedText";
import { preselect } from "@/components/prompts/GenerateDialog";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

describe("Live Answer rendering (FR-PA-06, ui-ux §9)", () => {
  it("never interprets engine HTML: a script tag in the answer renders as text", () => {
    const text = 'Try <script>alert(1)</script> and <img src=x onerror=alert(2)> HubSpot CRM today.';
    const start = text.indexOf("HubSpot CRM");
    const { container } = render(<HighlightedText text={text} highlights={[{ char_start: start, char_end: start + 11, class: "brand-positive", entity_id: null }]} />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
    expect(container.querySelectorAll("mark")).toHaveLength(1);
    expect(container.querySelector("mark")?.textContent).toBe("HubSpot CRM");
  });

  it("marks come only from the offset map; out-of-range spans are ignored", () => {
    const { container } = render(<HighlightedText text="short" highlights={[{ char_start: 2, char_end: 99, class: "other-neutral", entity_id: null }]} />);
    expect(container.querySelectorAll("mark")).toHaveLength(0);
    expect(container.textContent).toBe("short");
  });
});

describe("prompt activation (plans-and-entitlements §10)", () => {
  const v = (id: string, a: string) => ({ prompt_id: id, intent_archetype: a }) as never;
  it("pre-selects one per archetype family before any second pick (FR-CRD-07)", () => {
    const picked = preselect([v("1", "recommendation"), v("2", "recommendation"), v("3", "alternatives"), v("4", "pricing_value")], 3);
    expect(picked).toEqual(["1", "3", "4"]);
  });

  async function call(method: string, path: string, cookie?: string, body?: unknown, extra: Record<string, string> = {}) {
    const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined }));
    return { res, json: await res.json() };
  }

  it("manual prompts are free; generated prompts are priced per activation; caps bind all-or-nothing", async () => {
    const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const { json: projects } = await call("GET", "/v1/projects", cookie);
    const hub = projects.data.find((p: { slug: string }) => p.slug === "hubspot-crm");
    const before = Number((await call("GET", "/v1/billing/wallet", cookie)).json.data.available);

    const added = await call("POST", `/v1/projects/${hub.id}/prompts`, cookie, { text: "best CRM for a nonprofit" });
    expect(added.res.status).toBe(201);
    expect(Number((await call("GET", "/v1/billing/wallet", cookie)).json.data.available)).toBe(before);

    // Decision 95a: generation answers 202 and settles a moment later; the prompts exist only once it has.
    const accepted = await call("POST", `/v1/projects/${hub.id}/prompts/generate`, cookie, { batch_size: 1 });
    expect(accepted.res.status).toBe(202);
    expect(accepted.json.data).toMatchObject({ status: "pending", poll_url: `/v1/projects/${hub.id}/prompts/generations/${accepted.json.data.generation_batch_id}` });
    const pollUrl = accepted.json.data.poll_url as string;
    const early = await call("GET", pollUrl, cookie);
    expect(early.json.data).toMatchObject({ status: "pending", result: null, failure_code: null, completed_at: null });
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 5000 });
    const gen = await call("GET", pollUrl, cookie);
    vi.useRealTimers();
    expect(gen.json.data.status).toBe("succeeded");
    gen.json.data = gen.json.data.result;
    expect(gen.json.data.variants).toHaveLength(15);

    // The API contract caps batch_size at 4 (variants per archetype); a prompt count such as 15 is refused, as the real API refuses it.
    for (const bad of [0, 5, 15]) {
      const refused = await call("POST", `/v1/projects/${hub.id}/prompts/generate`, cookie, { batch_size: bad });
      expect(refused.res.status).toBe(400);
    }
    const tooMany = await call("POST", `/v1/projects/${hub.id}/prompts/activate`, cookie, { prompt_ids: gen.json.data.variants.map((x: { prompt_id: string }) => x.prompt_id) });
    expect(tooMany.json.error.code).toBe("entitlement_exceeded");

    const one = { prompt_ids: [gen.json.data.variants[0].prompt_id] };
    const preview = await call("POST", `/v1/projects/${hub.id}/prompts/activate/preview`, cookie, one);
    expect(preview.json.data).toEqual({ credits: 1, prompts: { requested: 1, already_active: 0, free: 0, charged: 1 }, credits_charged: 0 });
    expect(Number((await call("GET", "/v1/billing/wallet", cookie)).json.data.available)).toBe(before); // a preview is read-only

    const missing = await call("POST", `/v1/projects/${hub.id}/prompts/activate`, cookie, one);
    expect(missing.res.status).toBe(400);
    const stale = await call("POST", `/v1/projects/${hub.id}/prompts/activate`, cookie, one, { "x-nominara-confirmed-credits": "9" });
    expect(stale.res.status).toBe(409);
    expect(stale.json.error.code).toBe("price_changed");
    expect(stale.json.error.details).toMatchObject({ shown: 9, recomputed: 1 });
    expect(Number((await call("GET", "/v1/billing/wallet", cookie)).json.data.available)).toBe(before);

    const ok = await call("POST", `/v1/projects/${hub.id}/prompts/activate`, cookie, one, { "x-nominara-confirmed-credits": "1" });
    expect(ok.json.data.summary.activated).toBe(1);
    expect(ok.json.data.credits_charged).toBe(1);
    expect(Number((await call("GET", "/v1/billing/wallet", cookie)).json.data.available)).toBe(before - 1);
  });
});
