import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RealtimeBridge } from "@/components/shell/RealtimeBridge";
import { qk } from "@/lib/query/keys";
import { useLiveStore } from "@/lib/stores/useLiveStore";

/** STORY-089 Bar AC5 (the completion half): a long-running command lands in the notification centre when it finishes, and links its run. */
const WS = "w1";
const P1 = "11111111-1111-4111-8111-111111111111";
const RUN = "99999999-9999-4999-8999-999999999999";

let emit: (e: { event: string; data: Record<string, unknown> }) => void = () => undefined;
vi.mock("@/lib/realtime/connect", () => ({
  connectRealtime: (_ws: string, onEvent: typeof emit) => {
    emit = onEvent;
    return { joinProject: () => undefined, joinedProjects: () => new Set<string>(), close: () => undefined };
  },
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

function mount(projects: unknown) {
  const qc = new QueryClient();
  qc.setQueryData(qk.projects(WS), projects);
  qc.setQueryData(qk.me(), { active_workspace_id: WS });
  render(
    <QueryClientProvider client={qc}>
      <RealtimeBridge ws={WS} />
    </QueryClientProvider>,
  );
}
const notices = () => useLiveStore.getState().notices;
const completed = (status: "completed" | "partial" | "failed", captured = 4) => ({ run_id: RUN, project_id: P1, status, captured, failed: status === "completed" ? 0 : 2, duration_ms: 1, visibility_delta: null });

describe("STORY-089 Bar AC5: a finished run lands in the notification centre", () => {
  beforeEach(() => useLiveStore.getState().reset());
  afterEach(cleanup);

  it("run.completed notifies, names the project and links the run the bar enqueued", () => {
    mount([{ id: P1, slug: "hubspot-crm", name: "HubSpot CRM" }]);
    act(() => emit({ event: "run.completed", data: completed("completed") }));
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toMatchObject({ title: "Scan complete — HubSpot CRM", href: `/p/hubspot-crm/overview?run=${RUN}` });
    expect(notices()[0]!.body).toContain("4 answers captured");
  });

  it("a partial run does not say complete: it says how many engines failed", () => {
    mount([{ id: P1, slug: "hubspot-crm", name: "HubSpot CRM" }]);
    act(() => emit({ event: "run.completed", data: completed("partial", 3) }));
    expect(notices()[0]!.title).toBe("Scan finished with gaps — HubSpot CRM");
    expect(notices()[0]!.body).toContain("2 failed");
  });

  it("a run that captured nothing says so and never claims completion", () => {
    mount([{ id: P1, slug: "hubspot-crm", name: "HubSpot CRM" }]);
    act(() => emit({ event: "run.completed", data: completed("failed", 0) }));
    expect(notices()[0]!.title).toBe("Scan failed — HubSpot CRM");
  });

  it("a count the server did not send is never shown: no captured clause without a numeric captured", () => {
    mount([{ id: P1, slug: "hubspot-crm", name: "HubSpot CRM" }]);
    act(() => emit({ event: "run.completed", data: { run_id: RUN, project_id: P1, status: "completed" } }));
    act(() => emit({ event: "run.completed", data: { run_id: RUN, project_id: P1, status: "partial", captured: "4", failed: 2 } }));
    const [second, first] = notices();
    expect(first!.body ?? "").not.toMatch(/answers captured/);
    expect(second!.body ?? "").not.toMatch(/answers captured/);
    expect(second!.body).toContain("2 failed");
  });

  it("a project the shell has not loaded yet still notifies, without a link it cannot build", () => {
    mount(undefined);
    act(() => emit({ event: "run.completed", data: completed("completed") }));
    expect(notices()).toHaveLength(1);
    expect(notices()[0]!.title).toBe("Scan complete");
    expect(notices()[0]!.href).toBeUndefined();
  });
});
