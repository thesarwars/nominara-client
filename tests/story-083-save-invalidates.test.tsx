import { QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SchemaBuilder } from "@/components/tools/SchemaBuilder";
import { mount, ok } from "./helpers/story-095";

// STORY-085 AC3 (scenario 4): a run Save stores reaches the command bar's index, which only refreshes when the tool-run list is invalidated.
const saveSchemaFindings = vi.fn();
vi.mock("@/lib/api/tools", () => ({ saveSchemaFindings: (...a: unknown[]) => saveSchemaFindings(...a) }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => ({ ws: "ws-1" }) }));
vi.mock("@/components/feedback/toast", () => ({ useToasts: (sel: (s: { push: () => void }) => unknown) => sel({ push: vi.fn() }) }));
beforeEach(() => saveSchemaFindings.mockResolvedValue(ok({ id: "r1", statement: "s", not_tracked_note: "n", did_not_check: "d" })));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("STORY-083 Save and the command bar index", () => {
  it("STORY-085 AC3: a saved run invalidates the tool-run list", async () => {
    const spy = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    mount(<SchemaBuilder />);
    fireEvent.click(screen.getByRole("button", { name: /Save findings/ }));
    await waitFor(() => expect(saveSchemaFindings).toHaveBeenCalled());
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ["ws", "ws-1", "tool-runs"] }));
    spy.mockRestore();
  });
});
