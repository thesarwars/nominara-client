import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

/**
 * NFR-UI-06: timestamps render in the WORKSPACE timezone. The owner set Asia/Dhaka in Settings → Workspace and
 * "Last scan" still showed UTC, because every screen read the user's personal profile timezone from /me (UTC).
 */
vi.mock("@/lib/api/session", () => ({
  getMe: vi.fn(async () => ({ ok: true, data: { active_workspace_id: "w1", timezone: "UTC" }, wallet: null })),
  listWorkspaces: vi.fn(),
  getEntitlements: vi.fn(),
  getWallet: vi.fn(),
  getAccessGrants: vi.fn(),
}));
vi.mock("@/lib/api/settings", () => ({
  getWorkspace: vi.fn(async () => ({ ok: true, data: { id: "w1", timezone: "Asia/Dhaka" }, wallet: null, etag: '"v1"' })),
}));
import { useWorkspaceTimezone } from "@/lib/session";
import { fmtDateTime } from "@/lib/format";

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;

describe("display timezone", () => {
  it("is the workspace timezone, not the user's personal one", async () => {
    const { result } = renderHook(() => useWorkspaceTimezone(), { wrapper });
    await waitFor(() => expect(result.current).toBe("Asia/Dhaka"));
    // 02:16 UTC is 08:16 in Dhaka: the owner's "Last scan" should read 08:16 when the workspace is set to Dhaka.
    expect(fmtDateTime("2026-10-20T02:16:00Z", result.current)).toBe("Oct 20, 08:16");
  });

  it("no screen formats timestamps with the personal /me timezone", () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(name) && /\bme\??\.data\?\.timezone\b/.test(readFileSync(p, "utf8"))) offenders.push(p);
      }
    };
    walk(join(process.cwd(), "components"));
    walk(join(process.cwd(), "app"));
    expect(offenders).toEqual([]);
  });
});
