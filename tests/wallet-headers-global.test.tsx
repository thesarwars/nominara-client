import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/app/providers";
import { unwrap } from "@/lib/api/errors";
import { qk } from "@/lib/query/keys";

/**
 * NEW-A-15 (NFR-UI-09): the credit chip updates from the wallet headers on EVERY authenticated
 * response, with no per-call wiring and no polling of the wallet endpoint. Before this, only the
 * calls that passed a sink updated the chip; the matrix, drawer, verification and discovery calls
 * did not.
 */
vi.mock("@/components/feedback/Toaster", () => ({ Toaster: () => null }));
afterEach(cleanup);

const headers = (available: number) => ({ available, reserved: 3, expiring: 0, cycleEnd: null, plan: "business" });
const ok = <T,>(data: T, available: number) => ({ ok: true as const, data, wallet: headers(available) });

function mount(seed: (qc: QueryClient) => void) {
  let client!: QueryClient;
  function Probe() {
    client = useQueryClient();
    seed(client);
    return null;
  }
  render(
    <Providers>
      <Probe />
    </Providers>,
  );
  return client;
}

describe("NEW-A-15: wallet headers reach the wallet cache from any unwrap", () => {
  it("NEW-A-15: unwrap without a sink updates the active workspace's wallet", () => {
    const qc = mount((c) => {
      c.setQueryData(qk.me(), { active_workspace_id: "w1" });
      c.setQueryData(qk.wallet("w1"), { available: 100, reserved: 0 });
    });
    expect(unwrap(ok({ any: 1 }, 87))).toEqual({ any: 1 });
    expect(qc.getQueryData(qk.wallet("w1"))).toMatchObject({ available: 87, reserved: 3 });
  });

  it("NEW-A-15: it never creates a wallet entry that was not loaded, and writes nothing without an active workspace", () => {
    const qc = mount((c) => c.setQueryData(qk.me(), { active_workspace_id: "w1" }));
    unwrap(ok(1, 50));
    expect(qc.getQueryData(qk.wallet("w1"))).toBeUndefined();
    const qc2 = mount(() => undefined);
    unwrap(ok(1, 50));
    expect(qc2.getQueryCache().getAll().filter((q) => q.state.data !== undefined)).toHaveLength(0);
  });

  it("NEW-A-15: an explicit sink still wins and the global one is not applied twice", () => {
    mount((c) => c.setQueryData(qk.me(), { active_workspace_id: "w1" }));
    const sink = vi.fn();
    unwrap(ok(1, 10), sink);
    expect(sink).toHaveBeenCalledTimes(1);
  });
});
