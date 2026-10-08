import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Overview } from "@/components/overview/Overview";
import { PlanSection } from "@/components/plan/PlanSection";
import { RunStatus } from "@/components/overview/RunStatus";
import { PromptsSection } from "@/components/prompts/PromptsSection";

/**
 * NEW-A-6 checkpoint-2 (NFR-UI-05): each Track A screen, rendered with its REAL data wrappers over
 * a transport that answers 503 or cannot be reached, ends in an error state with a Retry that
 * asks again. Never a blank panel and never a skeleton that does not resolve. (A run against a
 * real API returning 503 is collected in NEW-A-17.)
 */
let mode: "503" | "unreachable" | "hang" = "503";
const hits = vi.fn();
const problem503 = { type: "x", title: "degraded", status: 503, error: { code: "degraded", message: "The service is degraded.", request_id: "r" } };
const method = (verb: string) =>
  vi.fn(async (path: string) => {
    hits(verb, path);
    if (mode === "hang") return new Promise<never>(() => undefined);
    if (mode === "unreachable") throw new TypeError("fetch failed");
    return { data: undefined, error: problem503, response: new Response(JSON.stringify(problem503), { status: 503 }) };
  });
vi.mock("@/lib/api/transport", async (orig) => ({
  ...(await orig<object>()),
  client: async () => ({ GET: method("GET"), POST: method("POST"), PATCH: method("PATCH"), PUT: method("PUT"), DELETE: method("DELETE") }),
  params: (path: object, query?: object) => ({ params: { path, query } }),
}));
const project = { id: "p1", slug: "acme", name: "Acme", prompts_active: 5, status: "active" };
const q = (data: unknown) => ({ data, isLoading: false, isError: false });
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ me: q({ active_workspace_id: "w1", timezone: "UTC" }), ws: "w1", ents: q({ plan_key: "business", entitlements: {} }), wallet: q({ available: 100 }), projects: q([project]), zeroProjectTier: false, projectsMax: 10 }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/p/acme/overview",
  useSearchParams: () => new URLSearchParams("tf=30d"),
  useParams: () => ({ project: "acme" }),
}));

beforeEach(() => hits.mockClear());
afterEach(cleanup);
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const SCREENS = [
  ["Overview", () => <Overview />, "/v1/projects/{id}/scorecards"],
  ["Prompts", () => <PromptsSection />, "/v1/projects/{id}/matrix"],
  ["Plan", () => <PlanSection />, "/v1/projects/{id}/tasks"],
  ["Deep scan status", () => <RunStatus ws="w1" runId="r1" onClose={() => undefined} />, "/v1/runs/{id}"],
] as const;

for (const m of ["503", "unreachable"] as const) {
  describe(`NEW-A-6 NFR-UI-05: the API answers ${m}`, () => {
    for (const [name, ui, primary] of SCREENS) {
      it(`NEW-A-6: ${name} ends in an error state with Retry, and Retry asks again`, async () => {
        mode = m;
        wrap(ui());
        const retry = (await screen.findAllByRole("button", { name: /retry/i }, { timeout: 4000 }))[0]!;
        expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
        expect(screen.queryByText(/^0$/)).toBeNull();
        const before = hits.mock.calls.filter((c) => c[1] === primary).length;
        expect(before).toBeGreaterThan(0);
        await userEvent.click(retry);
        await waitFor(() => expect(hits.mock.calls.filter((c) => c[1] === primary).length).toBeGreaterThan(before));
      });
    }
  });
}

describe("NEW-A-6 NFR-UI-05: while the API has not answered", () => {
  for (const [name, ui] of SCREENS) {
    it(`NEW-A-6: ${name} shows a skeleton, not a blank panel`, async () => {
      mode = "hang";
      const { container } = wrap(ui());
      await new Promise((r) => setTimeout(r, 50));
      expect(container.querySelector(".animate-pulse")).not.toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
    });
  }
});
