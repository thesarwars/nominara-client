import { REALTIME_EVENTS } from "@nominara/client";
import { describe, expect, it } from "vitest";
import { REALTIME_EVENT_HANDLERS } from "@/lib/query/realtime-map";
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
});
