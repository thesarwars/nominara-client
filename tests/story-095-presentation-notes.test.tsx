import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RunResult } from "@/components/tools/RunResult";
import { mount, SAMPLE, storedScan } from "./helpers/story-095";

// STORY-095 AC9 (scenario 7): the disclaimer copy of a stored run is the snapshot's own notes: the API stores them with the run (batch 15) and serves them in
// `presentation`, so a re-opened run shows the wording it was written with, never the wording of today's build, and the client composes none of its own.
vi.mock("@/components/shell/useShell", () => ({ useShell: () => ({ ws: "ws-1", ents: { data: undefined }, wallet: { data: { available: 5 } } }) }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWorkspaceTimezone: () => "UTC", useWalletSink: () => undefined }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
afterEach(cleanup);

const OLD = { not_tracked_note: "Not tracked (as worded in September): this scan is not part of any project.", did_not_check: "September wording: one query, one sample per engine." };

describe("STORY-095 AC9: stored presentation notes", () => {
  it("scenario 7: the notes on screen are exactly the ones the run was stored with, and the sample statement is the snapshot's own", () => {
    const run = storedScan({ presentation: OLD });
    expect(run.notes).toEqual([OLD.not_tracked_note, OLD.did_not_check, SAMPLE]);
    mount(<RunResult run={run} tz="UTC" />);
    expect(screen.getByText(OLD.not_tracked_note)).toBeTruthy();
    expect(screen.getByText(OLD.did_not_check)).toBeTruthy();
    expect(screen.getByText(SAMPLE)).toBeTruthy();
  });

  it("scenario 7: two runs stored with different wording each show their own; one is never rendered with the other's", () => {
    mount(<RunResult run={storedScan({ presentation: OLD })} tz="UTC" />);
    expect(screen.queryByText(/Not tracked — this result is not scored into any project\./)).toBeNull();
    cleanup();
    mount(<RunResult run={storedScan()} tz="UTC" />);
    expect(screen.getByText(/Not tracked — this result is not scored into any project\./)).toBeTruthy();
    expect(screen.queryByText(OLD.not_tracked_note)).toBeNull();
  });
});
