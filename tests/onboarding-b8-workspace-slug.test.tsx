import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn(), back: vi.fn() }) }));
vi.mock("@/lib/api/workspaces", () => ({ createWorkspace: vi.fn(), inviteMember: vi.fn(), startCheckout: vi.fn() }));
vi.mock("@/lib/session", () => ({ useMe: () => ({ data: { persona: null, user: { user_id: "u1" } } }) }));
import * as workspaces from "@/lib/api/workspaces";
import { WorkspaceStep } from "@/components/onboarding/WorkspaceStep";
import { slugTyped, slugToSend } from "@/lib/onboarding/workspace-slug";

const ok = (data: unknown) => ({ ok: true, status: 201, data, wallet: null }) as never;
const conflict = (reason: string) => ({ ok: false, status: 409, error: { code: "conflict", message: "server words", details: { reason }, request_id: "r" }, wallet: null }) as never;

beforeEach(() => {
  vi.resetAllMocks();
  push.mockReset();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
  vi.mocked(workspaces.createWorkspace).mockResolvedValue(ok({ id: "w1" }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const mount = () => render(<QueryClientProvider client={new QueryClient()}><WorkspaceStep /></QueryClientProvider>);
const submit = () => screen.getByRole("button", { name: /^create workspace$/i });
async function pickFree(u: ReturnType<typeof userEvent.setup>) {
  await u.click(screen.getByRole("radio", { name: /free/i }));
}

describe("STORY-195 AC2 / STORY-088: the workspace slug is sent", () => {
  it("STORY-195 AC2: the slug derived from the name is sent", async () => {
    const u = userEvent.setup();
    mount();
    await u.type(screen.getByLabelText(/workspace name/i), "Acme Co");
    await pickFree(u);
    await u.click(submit());
    await waitFor(() => expect(workspaces.createWorkspace).toHaveBeenCalledWith(expect.objectContaining({ name: "Acme Co", slug: "acme-co" })));
  });

  it("STORY-195 AC2: an edited slug is the one sent, typed hyphens included", async () => {
    const u = userEvent.setup();
    mount();
    await u.type(screen.getByLabelText(/workspace name/i), "Acme Co");
    const box = screen.getByLabelText(/workspace slug/i);
    await u.clear(box);
    await u.type(box, "Acme EU-team");
    expect(box).toHaveValue("acme-eu-team");
    await pickFree(u);
    await u.click(submit());
    await waitFor(() => expect(workspaces.createWorkspace).toHaveBeenCalledWith(expect.objectContaining({ slug: "acme-eu-team" })));
  });

  it("STORY-195 AC2: a trailing hyphen left in the box is not sent (the API accepts single hyphens between words only)", async () => {
    const u = userEvent.setup();
    mount();
    await u.type(screen.getByLabelText(/workspace name/i), "Acme Co");
    const box = screen.getByLabelText(/workspace slug/i);
    await u.clear(box);
    await u.type(box, "acme-");
    await pickFree(u);
    await u.click(submit());
    await waitFor(() => expect(workspaces.createWorkspace).toHaveBeenCalledWith(expect.objectContaining({ slug: "acme" })));
  });

  it("STORY-195 AC2 / decision 96(c): a reserved address is warned about before submit and cannot be submitted", async () => {
    const u = userEvent.setup();
    mount();
    await u.type(screen.getByLabelText(/workspace name/i), "Acme Co");
    const box = screen.getByLabelText(/workspace slug/i);
    await u.clear(box);
    await u.type(box, "Admin");
    expect(screen.getByText(/“admin” is kept by Nominara/i)).toBeInTheDocument();
    expect(box).toHaveAccessibleDescription(/kept by Nominara/i);
    await pickFree(u);
    expect(submit()).toBeDisabled();
    expect(workspaces.createWorkspace).not.toHaveBeenCalled();
    await u.clear(box);
    await u.type(box, "admin-co");
    expect(screen.queryByText(/kept by Nominara/i)).toBeNull();
    expect(submit()).toBeEnabled();
  });

  it("STORY-195 AC2: a name that derives a reserved address is warned about too, since the derived slug is what is sent", async () => {
    const u = userEvent.setup();
    mount();
    await u.type(screen.getByLabelText(/workspace name/i), "Support");
    expect(screen.getByText(/“support” is kept by Nominara/i)).toBeInTheDocument();
  });

  it("STORY-195 AC2: 409 slug_taken is said in plain words, names the address, creates nothing and leaves the form usable", async () => {
    const u = userEvent.setup();
    vi.mocked(workspaces.createWorkspace).mockResolvedValue(conflict("slug_taken"));
    mount();
    await u.type(screen.getByLabelText(/workspace name/i), "Acme Co");
    await pickFree(u);
    await u.click(submit());
    expect(await screen.findByRole("alert")).toHaveTextContent(/“acme-co” is already taken.*choose another/i);
    expect(screen.getByRole("alert")).not.toHaveTextContent("server words");
    expect(fetch).not.toHaveBeenCalled(); // no workspace switch: nothing was created
    expect(submit()).toBeEnabled();
    expect(push).not.toHaveBeenCalled();
  });

  it("STORY-195 AC2: 409 slug_reserved (a list the client's copy has drifted from) is said in plain words too", async () => {
    const u = userEvent.setup();
    vi.mocked(workspaces.createWorkspace).mockResolvedValue(conflict("slug_reserved"));
    mount();
    await u.type(screen.getByLabelText(/workspace name/i), "Acme Co");
    await pickFree(u);
    await u.click(submit());
    expect(await screen.findByRole("alert")).toHaveTextContent(/“acme-co” is kept by Nominara.*choose another/i);
    expect(submit()).toBeEnabled();
  });
});

describe("STORY-195 AC2: slug typing", () => {
  it("lowercases, turns anything else into single hyphens, and keeps a hyphen the person is in the middle of typing", () => {
    expect(slugTyped("Acme  EU_team")).toBe("acme-eu-team");
    expect(slugTyped("acme-")).toBe("acme-");
    expect(slugTyped("--acme")).toBe("acme");
    expect(slugTyped("a".repeat(80))).toHaveLength(60);
  });
  it("sends no trailing hyphen", () => {
    expect(slugToSend("acme-")).toBe("acme");
    expect(slugToSend("acme-eu")).toBe("acme-eu");
  });
});
