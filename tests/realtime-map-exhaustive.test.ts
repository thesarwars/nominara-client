import { REALTIME_EVENTS } from "@nominara/client";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { qk } from "@/lib/query/keys";
import { applyEvent, REALTIME_EVENT_HANDLERS } from "@/lib/query/realtime-map";
import { REALTIME_SUBSCRIPTIONS } from "@/lib/realtime/connect";

/**
 * STORY-123 AC5/AC6: the map holds EXACTLY the published §11 set. A 22nd event added to
 * @nominara/client with no handler fails here (and at compile time via `satisfies Record<…>`).
 */
const published = [...REALTIME_EVENTS].sort();

describe("STORY-123 scenario 7: the realtime map is exhaustive over the published events", () => {
  it("STORY-123 #7: the handler map has an entry for every published event, and no other", () => {
    expect(Object.keys(REALTIME_EVENT_HANDLERS).sort()).toEqual(published);
  });
  it("STORY-123 #7: the published set is the 21 the API declares (a 22nd must be added deliberately)", () => {
    expect(REALTIME_EVENTS).toHaveLength(21);
    expect(REALTIME_EVENTS).toContain("resync");
    expect(REALTIME_EVENTS).toContain("error");
    expect(REALTIME_EVENTS).not.toContain("run.canceled");
  });
  it("STORY-123 #7: the socket subscribes to every published event (derived, not hand-listed)", () => {
    expect([...REALTIME_SUBSCRIPTIONS].sort()).toEqual(published);
  });
  it("STORY-123 AC5: the two non-cache events have an entry that is explicitly empty", () => {
    expect(REALTIME_EVENT_HANDLERS.resync).toBeTypeOf("function");
    expect(REALTIME_EVENT_HANDLERS.error).toBeTypeOf("function");
  });
  it("STORY-123 AC5: the error frame invalidates nothing, even with every room joined", () => {
    const qc = new QueryClient();
    const keys = [qk.wallet("w1"), qk.summary("w1"), qk.projects("w1"), qk.scorecards("w1", "p1"), qk.tasks("w1", "p1")];
    for (const k of keys) qc.setQueryData(k, { seeded: true });
    applyEvent(qc, "w1", { event: "error", data: { close_code: 4403, reason: "forbidden" } }, { joinedProjects: new Set(["p1"]) });
    expect(keys.filter((k) => qc.getQueryState(k)?.isInvalidated)).toEqual([]);
  });
});
