import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CategoryEditor } from "@/components/project/CategoryEditor";
import { CategoryPicker } from "@/components/project/CategoryPicker";
import { mount, ok } from "./helpers/story-095";

// STORY-189 client (decisions 91, 93): the picker lists the taxonomy grouped by parent and searchable; a 422 names the field; the timing of a change is said in words.
const who = vi.hoisted(() => ({ role: "owner" as string | undefined }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs(undefined, null, () => who.role));
const api = vi.hoisted(() => ({ list: vi.fn(), confirm: vi.fn() }));
vi.mock("@/lib/api/categories", () => ({ listBusinessCategories: (...a: unknown[]) => api.list(...a) }));
vi.mock("@/lib/api/projects", () => ({ confirmDiscovery: (...a: unknown[]) => api.confirm(...a) }));

const rows = [
  { slug: "crm", name: "CRM software", parent_slug: "software", parent_name: "Software", description: "Customer relationship tools." },
  { slug: "help_desk", name: "Help desk software", parent_slug: "software", parent_name: "Software", description: "Ticketing." },
  { slug: "payments", name: "Payment processing", parent_slug: "finance", parent_name: "Finance", description: "Gateways." },
  { slug: "other", name: "Something else", parent_slug: null, parent_name: null, description: "Fits none." },
];
beforeEach(() => {
  who.role = "owner";
  api.list.mockResolvedValue(ok(rows));
  api.confirm.mockResolvedValue(ok({}));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("STORY-189 category picker", () => {
  it("STORY-189 AC (picker): categories are grouped under their parent, and a category with no parent sits in its own group", async () => {
    mount(<CategoryPicker value={null} onChange={vi.fn()} />);
    const software = await screen.findByRole("group", { name: "Software" });
    expect(within(software).getAllByRole("radio").map((r) => r.getAttribute("aria-label") ?? (r as HTMLInputElement).value)).toEqual(["crm", "help_desk"]);
    expect(screen.getByRole("group", { name: "Finance" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Other" })).toBeInTheDocument();
  });

  it("STORY-189 AC (picker): searching narrows the list by name, description or group, and an empty result says so", async () => {
    const u = userEvent.setup();
    mount(<CategoryPicker value={null} onChange={vi.fn()} />);
    await screen.findByRole("group", { name: "Software" });
    await u.type(screen.getByRole("searchbox", { name: /search categories/i }), "gateways");
    expect(screen.queryByRole("group", { name: "Software" })).toBeNull();
    expect(screen.getByRole("radio", { name: /payment processing/i })).toBeInTheDocument();
    await u.clear(screen.getByRole("searchbox", { name: /search categories/i }));
    await u.type(screen.getByRole("searchbox", { name: /search categories/i }), "zzzz");
    expect(screen.getByText(/no category matches/i)).toBeInTheDocument();
  });

  it("STORY-189 AC (picker): choosing a category reports its slug; the current one is checked", async () => {
    const u = userEvent.setup();
    const onChange = vi.fn();
    mount(<CategoryPicker value="crm" onChange={onChange} />);
    expect(await screen.findByRole("radio", { name: /crm software/i })).toBeChecked();
    await u.click(screen.getByRole("radio", { name: /payment processing/i }));
    expect(onChange).toHaveBeenCalledWith("payments");
  });

  it("STORY-189 (states): a failed load shows an error with a retry, never an empty list", async () => {
    api.list.mockResolvedValueOnce({ ok: false, status: 503, error: { code: "degraded", message: "down", request_id: "r" }, wallet: null });
    const u = userEvent.setup();
    mount(<CategoryPicker value={null} onChange={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("down");
    await u.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("group", { name: "Software" })).toBeInTheDocument();
  });
});

describe("STORY-189 category editor", () => {
  const editor = (props: Partial<React.ComponentProps<typeof CategoryEditor>> = {}) => mount(<CategoryEditor ws="w1" projectId="p1" current="crm" {...props} />);

  it("STORY-189 (93): the timing of a change is said in plain words: next nightly update, at most once in 7 days", async () => {
    const u = userEvent.setup();
    editor();
    await u.click(await screen.findByRole("button", { name: /change category/i }));
    expect(screen.getByText(/next nightly update/i)).toBeInTheDocument();
    expect(screen.getByText(/at most once in 7 days/i)).toBeInTheDocument();
  });

  it("STORY-189 (91): saving sends the override decision for the chosen slug and offers nothing before a different category is chosen", async () => {
    const u = userEvent.setup();
    editor();
    await u.click(await screen.findByRole("button", { name: /change category/i }));
    expect(screen.getByRole("button", { name: /save category/i })).toBeDisabled();
    await u.click(await screen.findByRole("radio", { name: /payment processing/i }));
    await u.click(screen.getByRole("button", { name: /save category/i }));
    await waitFor(() => expect(api.confirm).toHaveBeenCalledWith("p1", { category: { decision: "override", value: "payments" } }));
  });

  it("STORY-189 AC2: a 422 validation_failed names the field it refused", async () => {
    const u = userEvent.setup();
    api.confirm.mockResolvedValue({ ok: false, status: 422, error: { code: "validation_failed", message: "category is not one of the business categories", details: { issues: [{ path: ["fields", "category", "value"], message: "unknown business category" }] }, request_id: "r" }, wallet: null });
    editor();
    await u.click(await screen.findByRole("button", { name: /change category/i }));
    await u.click(await screen.findByRole("radio", { name: /payment processing/i }));
    await u.click(screen.getByRole("button", { name: /save category/i }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/category/i);
    expect(alert).toHaveTextContent(/unknown business category/i);
  });

  it("STORY-189 (low confidence): an unconfirmed low-confidence category is marked as needing confirmation, in text", async () => {
    editor({ lowConfidence: true });
    expect(await screen.findByText(/needs confirmation/i)).toBeInTheDocument();
    expect(await screen.findByText("CRM software")).toBeInTheDocument();
  });

  it("STORY-189 (low confidence): the held low-confidence value can be confirmed as it stands, sending the accept decision", async () => {
    const u = userEvent.setup();
    editor({ lowConfidence: true });
    await u.click(await screen.findByRole("button", { name: /change category/i }));
    const confirm = screen.getByRole("button", { name: /confirm category/i });
    expect(confirm).toBeEnabled();
    await u.click(confirm);
    await waitFor(() => expect(api.confirm).toHaveBeenCalledWith("p1", { category: { decision: "accept" } }));
  });

  it("STORY-189 (permissions): a role that cannot update the project gets a disabled control that names why", async () => {
    who.role = "viewer";
    editor();
    expect(await screen.findByRole("button", { name: /change category/i })).toBeDisabled();
    expect(screen.getByText(/requires .* access/i)).toBeInTheDocument();
  });

  it("STORY-189 (states): with no category held the editor says so and offers to choose one", async () => {
    editor({ current: null });
    expect(await screen.findByText(/no category yet/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /choose a category/i })).toBeInTheDocument();
  });
});
