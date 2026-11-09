import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// STORY-085 / decision 78(c): the command bar opens a screen "prefilled". The bar sends the server's prefill (project_name, project_id, name,
// email, role) as a query string; these tests assert the INPUT VALUES the target screens show, not the URL the bar pushed.
const search = vi.fn(() => new URLSearchParams());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }), usePathname: () => "/", useSearchParams: () => search() }));
vi.mock("@/lib/env", () => ({ IS_DEMO: false, DATA_SOURCE: "api" }));
/** Every API function never settles: the screens render their forms and nothing reaches a network. */
vi.mock("@/lib/api/tools", async (orig) => (await import("./helpers/never-api")).neverSettles(await orig<Record<string, unknown>>()));
vi.mock("@/lib/api/settings", async (orig) => (await import("./helpers/never-api")).neverSettles(await orig<Record<string, unknown>>()));
vi.mock("@/lib/api/workspaces", async (orig) => (await import("./helpers/never-api")).neverSettles(await orig<Record<string, unknown>>()));
vi.mock("@/lib/api/projects", async (orig) => (await import("./helpers/never-api")).neverSettles(await orig<Record<string, unknown>>()));
vi.mock("@/components/settings/ApiKeysPanel", () => ({ ApiKeysPanel: () => null }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWorkspaceTimezone: () => "UTC", useWalletSink: () => undefined, useWorkspaceId: () => "w1", useEntitlements: () => ({ isLoading: false, data: undefined }) }));
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({
    me: { data: { timezone: "UTC", user: { user_id: "u1", email: "owner@example.com" } } },
    ws: "w1",
    ents: { data: undefined },
    wallet: { data: { available: 100, reserved: 0 } },
    projects: { isLoading: false, data: [{ id: "p-1", slug: "hubspot-crm", name: "HubSpot CRM", root_domain: "hubspot.com", prompts_active: 0 }] },
  }),
}));

import { ProjectStep } from "@/components/onboarding/ProjectStep";
import { TeamSettings } from "@/components/settings/TeamSettings";
import { AuxAuditTool } from "@/components/tools/AuxAuditTool";
import { CompetitorFinder } from "@/components/tools/CompetitorFinder";
import { PromptResearch } from "@/components/tools/PromptResearch";
import { VisibilityScan } from "@/components/tools/VisibilityScan";

const mount = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const at = (q: string) => search.mockImplementation(() => new URLSearchParams(q));
beforeEach(() => at(""));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const value = (label: RegExp | string) => (screen.getByLabelText(label) as HTMLInputElement | HTMLSelectElement).value;

describe("STORY-085 / decision 78(c): the screen a command opens shows the prefill it was sent", () => {
  it("invite: the email and the role land in the invite form", async () => {
    at("email=jo%40example.com&role=viewer");
    mount(<TeamSettings />);
    expect(value(/^email$/i)).toBe("jo@example.com");
    expect(value(/^role/i)).toBe("viewer");
  });

  it("invite: a role the screen does not know is ignored, the default stays", () => {
    at("email=jo%40example.com&role=superuser");
    mount(<TeamSettings />);
    expect(value(/^role/i)).toBe("analyst");
  });

  it("create project: the name lands in the project form", () => {
    at("name=Acme");
    mount(<ProjectStep />);
    expect(value(/^name/i)).toBe("Acme");
  });

  it("visibility scan: the project name is the brand field", () => {
    at("project_name=HubSpot%20CRM");
    mount(<VisibilityScan />);
    expect(value(/brand or product/i)).toBe("HubSpot CRM");
  });

  it("visibility scan: a project id alone resolves to that project's name", () => {
    at("project_id=p-1");
    mount(<VisibilityScan />);
    expect(value(/brand or product/i)).toBe("HubSpot CRM");
  });

  it("prompt research: the project name is the brand or topic field", () => {
    at("project_name=HubSpot%20CRM");
    mount(<PromptResearch />);
    expect(value(/brand or topic/i)).toBe("HubSpot CRM");
  });

  it("competitor finder: a project id resolves to the site the field takes", () => {
    at("project_id=p-1&project_name=HubSpot%20CRM");
    mount(<CompetitorFinder />);
    expect(value(/your site/i)).toBe("https://hubspot.com");
  });

  it("aux audit: a project id resolves to the URL the field takes", () => {
    at("project_id=p-1&project_name=HubSpot%20CRM");
    mount(<AuxAuditTool />);
    expect(value(/^url$/i)).toBe("https://hubspot.com");
  });

  it("a free-text project name that is no project leaves the URL fields empty rather than inventing a site", () => {
    at("project_name=Nobody");
    mount(<AuxAuditTool />);
    expect(value(/^url$/i)).toBe("");
  });
});

describe("STORY-085 / decision 78(c): prefill is validated, never submitted", () => {
  it("invite: an address that is not an address is not put in the field", () => {
    at("email=not-an-email");
    mount(<TeamSettings />);
    expect(value(/^email$/i)).toBe("");
  });

  it("create project: a name past the field's limit, or with control characters, is dropped", () => {
    at(`name=${"x".repeat(300)}`);
    mount(<ProjectStep />);
    expect(value(/^name/i)).toBe("");
    cleanup();
    at("name=Ac%00me%0A");
    mount(<ProjectStep />);
    expect(value(/^name/i)).toBe("");
  });
});
