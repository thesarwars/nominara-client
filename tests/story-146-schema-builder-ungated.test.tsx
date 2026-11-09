import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SchemaBuilder } from "@/components/tools/SchemaBuilder";
import { toolGate, ToolsStrip } from "@/components/command-center/ToolsStrip";
import { TOOL_SCHEDULE } from "@/lib/credits/schedule";
import type { Entitlements } from "@/lib/api/contract";

// STORY-146 AC3: Schema Builder is not plan-gated — plans-and-entitlements §2 makes it free and unlimited on every tier.
// Asserted where the decision is made (the schedule row and toolGate), on the rendered tile, and on the tool itself, with
// the harshest entitlement set there is: every boolean entitlement stated false.
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWorkspaceTimezone: () => "UTC" }));
vi.mock("@/lib/api/tools", () => ({ saveSchemaFindings: vi.fn() }));

const everythingOff = {
  plan_key: "free",
  entitlements: Object.fromEntries(["optimizer.enabled", "tools.schema_builder", "tools.enabled", "aux.enabled", "exports.enabled", "api.enabled"].map((k) => [k, { value: false, live: true }])),
} as unknown as Entitlements;

afterEach(cleanup);

describe("STORY-146 AC3: Schema Builder is never plan-gated", () => {
  const row = TOOL_SCHEDULE.find((t) => t.key === "schema_builder")!;

  it("STORY-146 AC3: the schedule row names no entitlement and costs 0 credits", () => {
    expect(row.entitlement).toBeUndefined();
    expect(row.parts).toEqual([{ credits: 0 }]);
  });

  it("STORY-146 AC3: toolGate leaves it enabled whatever the plan states false", () => {
    expect(toolGate(row, everythingOff)).toEqual({ disabled: false });
    expect(toolGate(row, undefined)).toEqual({ disabled: false });
  });

  it("STORY-146 AC3: its tile on a free plan is a link that says free, with no plan requirement", () => {
    render(<ToolsStrip available={0} ents={everythingOff} />);
    const link = screen.getByRole("link", { name: /Schema Builder/ });
    expect(link.getAttribute("href")).toBe("/tools/schema-builder");
    expect(link.textContent).toMatch(/free/i);
    expect(link.closest("li")!.textContent).not.toMatch(/Requires the|Not available on your plan/);
  });

  it("STORY-146 AC3: the tool renders its builder without reading any entitlement", () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <SchemaBuilder />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("heading", { name: "Schema Builder" })).toBeTruthy();
    expect(screen.queryByText(/Requires the|upgrade|Not available on your plan/i)).toBeNull();
  });
});
