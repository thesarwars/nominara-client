import { beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-195 AC5 (decision 96a): the sentiment-alerts setting is `sentiment_alerts` on PATCH notification-preferences, alone (the digest is left as it is); null returns it to the default (on). */
type Call = { method: string; path: string; init?: { body?: unknown } };
const calls: Call[] = [];
vi.mock("@/lib/api/transport", async (orig) => {
  const real = await orig<typeof import("@/lib/api/transport")>();
  return { ...real, client: async () => ({ PATCH: async (path: string, init?: Call["init"]) => (calls.push({ method: "PATCH", path, init }), { data: { data: { digest_cadence: "weekly", is_default: true, sentiment_alerts: false } }, response: new Response(null, { status: 200 }) }) }) };
});
import * as notifications from "@/lib/api/notifications";

beforeEach(() => void (calls.length = 0));

describe("STORY-195 AC5: updateSentimentAlerts wire", () => {
  it("sends only sentiment_alerts", async () => {
    await notifications.updateSentimentAlerts("w1", false);
    expect(calls[0]).toMatchObject({ method: "PATCH", path: "/v1/workspaces/{id}/notification-preferences", init: { body: { sentiment_alerts: false } } });
    expect(Object.keys(calls[0]!.init!.body as object)).toEqual(["sentiment_alerts"]);
  });
  it("null is sent as null: back to the default", async () => {
    await notifications.updateSentimentAlerts("w1", null);
    expect(calls[0]!.init!.body).toEqual({ sentiment_alerts: null });
  });
});
