import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SchemaBuilder } from "@/components/tools/SchemaBuilder";
import { mount, ok } from "./helpers/story-095";

// STORY-083 client (decisions 78a, 82): the pasted check runs in the browser; Save sends findings only to POST /v1/tools/schema-builder. URL mode is tests/story-083-url-mode.test.tsx.
// Shapes read from nominara-api contracts/tools/schema-builder.schema.ts and the generated client (saveSchemaBuilderRun).
const t = { save: vi.fn() };
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWorkspaceTimezone: () => "UTC" }));
vi.mock("@/lib/api/tools", () => ({ saveSchemaFindings: (...a: unknown[]) => t.save(...a) }));

const STATEMENT = "Checked in your browser: the markup you pasted was not sent to Nominara, and only these findings were saved.";
const SECRET = "StagingOnlyProduct-7731";
const markup = JSON.stringify({ "@context": "https://schema.org", "@type": "Product", name: SECRET });
const saved = (over: Record<string, unknown> = {}) => ({
  id: "11111111-1111-4111-8111-111111111111", tool_key: "schema_builder", mode: "check", entity_type: null, vocab_version: "schema-vocab@2026.08",
  findings: [{ consequence: "Engines can name you but cannot show your price", title: "Price missing", rule_code: "AUX-R-012", severity: "high", position: null, field: "offers.price" }],
  credits_charged: 0, not_tracked: true, not_tracked_note: "Not tracked — a check is not scored into any project.", did_not_check: "Nothing was fetched and no page was compared.", statement: STATEMENT, ...over,
});
const openCheck = () => {
  mount(<SchemaBuilder />);
  fireEvent.click(screen.getByRole("tab", { name: "Check" }));
};
const paste = (v: string) => {
  fireEvent.change(screen.getByLabelText(/Paste JSON-LD/), { target: { value: v } });
  fireEvent.click(screen.getByRole("button", { name: /Check — free/ }));
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("STORY-083 Schema Builder client", () => {
  it("STORY-083 scenario 6 (AC6, 78a): checking pasted markup sends nothing: no fetch, no save, until Save is pressed", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    openCheck();
    paste(markup);
    expect(screen.getByText(/Engines can name you but cannot show your price/)).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(t.save).not.toHaveBeenCalled();
  });

  it("STORY-083 (78a): Save sends findings only — never the pasted markup, a value from it or a message — and shows the stored statement", async () => {
    t.save.mockResolvedValue(ok(saved()));
    openCheck();
    paste(markup);
    fireEvent.click(screen.getByRole("button", { name: /Save findings — free/ }));
    await screen.findByText(STATEMENT);
    expect(t.save).toHaveBeenCalledTimes(1);
    const body = t.save.mock.calls[0]![0] as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["entity_type", "findings", "mode", "vocab_version"]);
    expect(body.mode).toBe("check");
    expect(body.entity_type).toBeNull();
    expect(body.vocab_version).toMatch(/^schema-vocab@\d{4}\.\d{2}$/);
    for (const f of body.findings as Record<string, unknown>[]) expect(Object.keys(f).sort()).toEqual(["field", "position", "rule_code", "severity"]);
    expect(JSON.stringify(t.save.mock.calls)).not.toContain(SECRET);
    expect(screen.getByText(/Not tracked/)).toBeTruthy();
    expect(screen.getByText("Nothing was fetched and no page was compared.")).toBeTruthy();
  });

  it("STORY-083 (78a): a parse finding is saved with its line and column and no text", async () => {
    t.save.mockResolvedValue(ok(saved({ findings: [] })));
    openCheck();
    paste('{\n "name": }');
    expect(screen.getByText(/line 2/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Save findings — free/ }));
    await waitFor(() => expect(t.save).toHaveBeenCalled());
    const f = (t.save.mock.calls[0]![0] as { findings: { rule_code: string; position: { line: number } }[] }).findings;
    expect(f[0]!.rule_code).toBe("AUX-R-008");
    expect(f[0]!.position.line).toBe(2);
  });

  it("STORY-083 (78a): a refused save keeps the findings on screen and states the reason", async () => {
    t.save.mockResolvedValue({ ok: false, status: 400, error: { code: "validation_failed", message: "findings: too many", request_id: "r" }, wallet: null });
    openCheck();
    paste(markup);
    fireEvent.click(screen.getByRole("button", { name: /Save findings — free/ }));
    await screen.findByText(/findings: too many/);
    expect(screen.getByText(/Engines can name you but cannot show your price/)).toBeTruthy();
  });

  it("STORY-083 (decision 82): the paste path is unchanged beside the URL option, and the contradiction check stays unavailable for pasted markup", () => {
    openCheck();
    expect(screen.getByLabelText(/Paste JSON-LD/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /contradiction/i })).toBeDisabled();
  });

  it("STORY-083 scenario 4 (AC4): Build shows the findings on the composed output and saves them with the entity type", async () => {
    t.save.mockResolvedValue(ok(saved({ mode: "build", entity_type: "SoftwareApplication" })));
    mount(<SchemaBuilder />);
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: SECRET } });
    expect(screen.getByText(/Engines can name you but cannot show your price/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Save findings — free/ }));
    await screen.findByText(STATEMENT);
    const body = t.save.mock.calls[0]![0] as { mode: string; entity_type: string };
    expect([body.mode, body.entity_type]).toEqual(["build", "SoftwareApplication"]);
    expect(JSON.stringify(t.save.mock.calls)).not.toContain(SECRET);
  });

  it("STORY-083 (AC2): an unanswered FAQ line is flagged as left out, never written as empty text", () => {
    mount(<SchemaBuilder />);
    fireEvent.change(screen.getByLabelText("Entity type"), { target: { value: "FAQPage" } });
    fireEvent.change(screen.getByLabelText(/Questions and answers/), { target: { value: "Is it free?" } });
    expect(screen.getByText(/1 line without an answer is left out/)).toBeTruthy();
    expect(document.querySelector("pre")!.textContent).not.toContain('"text": ""');
  });
});
