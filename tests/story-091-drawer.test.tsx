import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-091, the Live Answer drawer: scenarios 13, 14 (through the drawer), 16, 17, 18, 19. */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
const api = vi.hoisted(() => ({ getResult: vi.fn(), getRawUrl: vi.fn(), reparse: vi.fn() }));
vi.mock("@/lib/api/prompts", async (orig) => ({ ...(await orig<object>()), getResult: api.getResult, getRawUrl: api.getRawUrl, reparseResult: api.reparse }));

import { LiveAnswerDrawer } from "@/components/prompts/LiveAnswerDrawer";
import { RETENTION_COPY } from "@/lib/copy/metrics";
import { useToasts } from "@/components/feedback/toast";

const TEXT = "Acme CRM is our first pick. HubSpot is also fine. See https://acme.example/pricing for details.";
const at = (s: string) => TEXT.indexOf(s);
const doc = (over: Record<string, unknown> = {}) => ({
  prompt: { text: "best crm for startups" },
  engine: { key: "gemini", display_name: "Gemini", capture_mode: "api", adapter_version: "1.4.0" },
  cache: { layer: "l1", hit: true, source_result_id: null },
  capture: { captured_at: "2026-10-27T10:00:00Z", response_chars: TEXT.length },
  metrics: { brand_present: true, brand_rank_position: 1, share_of_voice: 0.5, citation_count: 2, owned_citation_count: 1, sentiment_label: "positive", scoring_version: "v3" },
  raw_response: { text: TEXT },
  highlight_map: [
    { char_start: at("Acme CRM"), char_end: at("Acme CRM") + 8, class: "brand-positive", entity_id: "e-acme" },
    { char_start: at("HubSpot"), char_end: at("HubSpot") + 7, class: "competitor-neutral", entity_id: "e-hub" },
  ],
  entities: [
    { entity_type: "brand", entity_id: "e-acme", label: "Acme CRM", rank_position: 1, position_class: "recommendation", render: { form: "structured_row", attrs: ["price"], score: 0.8 }, sentiment: { label: "positive", evidence_char_start: 0, evidence_char_end: 28 } },
    { entity_type: "competitor", entity_id: "e-hub", label: "HubSpot", rank_position: 2, position_class: "also_consider", render: { form: "bare_text", attrs: [], score: 0.1 }, sentiment: { label: "neutral", evidence_char_start: null, evidence_char_end: null } },
  ],
  citations: [
    { slot_index: 1, domain: "acme.example", path: "/pricing", is_owned: true, is_competitor: false, source_class: "vendor_owned" },
    { slot_index: 2, domain: "g2.com", path: "/compare", is_owned: false, is_competitor: true, source_class: "review_marketplace" },
  ],
  flags: ["list_truncated"],
  ...over,
});

const show = (props: Partial<React.ComponentProps<typeof LiveAnswerDrawer>> = {}, onClose = vi.fn()) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><LiveAnswerDrawer ws="w1" projectId="p1" projectSlug="acme" resultId="r1" displacement={null} timeZone="UTC" onClose={onClose} {...props} /></QueryClientProvider>);
const answerOf = (root: HTMLElement) => root.querySelector("section[aria-labelledby='ans-h'] .whitespace-pre-wrap")!.textContent;
const problem = (status: number, code: string, message: string) => ({ ok: false, status, error: { code, message, request_id: "r" }, wallet: null });

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.getResult.mockResolvedValue({ ok: true, data: doc(), wallet: null });
  useToasts.setState({ toasts: [] });
});
afterEach(cleanup);

describe("STORY-091 drawer", () => {
  it("STORY-091 s13: shows the verbatim answer, highlights, per-mention sentiment with its evidence, citations, render form, position class and flags", async () => {
    const { baseElement } = show();
    await screen.findByText(/Verbatim answer/i);
    const dlg = within(screen.getByRole("dialog"));
    expect(answerOf(baseElement)).toBe(TEXT);
    expect(Array.from(baseElement.querySelectorAll("mark")).map((m) => [m.textContent, m.getAttribute("data-entity-id")])).toEqual([["Acme CRM", "e-acme"], ["HubSpot", "e-hub"]]);
    // per-mention sentiment WITH its evidence span; a mention with no span shows none (not an empty quote)
    const acme = dlg.getByText("Acme CRM", { selector: "span.font-medium" }).closest("li")!;
    expect(acme.textContent).toMatch(/positive/i);
    expect(acme.querySelector("p")!.textContent).toBe("“Acme CRM is our first pick.”");
    expect(acme.textContent).toMatch(/recommendation clause/);
    expect(acme.textContent).toMatch(/render structured row \(price\)/);
    const hub = dlg.getByText("HubSpot", { selector: "span.font-medium" }).closest("li")!;
    expect(hub.textContent).toMatch(/also consider/);
    expect(hub.querySelector("p")).toBeNull();
    // citations, flags, cache state with the true capture time
    expect(dlg.getByText("acme.example")).toBeTruthy();
    expect(dlg.getByText("g2.com")).toBeTruthy();
    expect(dlg.getByText("owned")).toBeTruthy();
    expect(dlg.getByText(/list truncated/i)).toBeTruthy();
    expect(dlg.getByText(/cached — captured Oct 27, 10:00/)).toBeTruthy();
  });

  it("STORY-091 s16: the four actions are present and each is labelled free (diagnose appears when there is a displacement to diagnose)", async () => {
    show({ displacement: { id: "d1" } as never });
    const dlg = within(await screen.findByRole("dialog"));
    await screen.findByText(/Verbatim answer/i);
    for (const name of [/^Raw/, /^Re-parse/, /^Create task/]) expect(dlg.getByRole("button", { name }).textContent).toMatch(/— free$/);
    const diagnose = dlg.getByRole("link", { name: /Diagnose displacement/ });
    expect(diagnose.textContent).toMatch(/— free$/);
    expect(diagnose.getAttribute("href")).toBe("/p/acme/competitors?displacement=d1");
  });

  it("STORY-091 s16: with no displacement the diagnose action is absent, and the other three are still all free", async () => {
    show();
    const dlg = within(await screen.findByRole("dialog"));
    await screen.findByText(/Verbatim answer/i);
    expect(dlg.queryByRole("link", { name: /Diagnose/ })).toBeNull();
    expect(dlg.getAllByRole("button").filter((b) => /Raw|Re-parse|Create task/.test(b.textContent ?? "")).every((b) => /free/.test(b.textContent ?? ""))).toBe(true);
  });

  it("STORY-091 s17: a capture past the retention window is explained in words, and nothing is opened", async () => {
    api.getRawUrl.mockResolvedValue(problem(507, "retention_exceeded", "Raw responses are kept for 30 days on your plan."));
    const open = vi.fn();
    vi.stubGlobal("open", open);
    show();
    await userEvent.click(await screen.findByRole("button", { name: /^Raw/ }));
    await waitFor(() => expect(useToasts.getState().toasts[0]?.title).toMatch(/past your plan.s retention/));
    expect(useToasts.getState().toasts[0]?.body).toBe(RETENTION_COPY.exceeded);
    expect(open).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("STORY-091 s18: an unstable prompt warns, in the drawer, that the ENGINE varies, with the observed stability and that it is not a platform defect", async () => {
    show({ stability: 0.42 });
    const dlg = within(await screen.findByRole("dialog"));
    await screen.findByText(/Verbatim answer/i);
    const warn = dlg.getByRole("note");
    expect(warn.textContent).toMatch(/engine/i);
    expect(warn.textContent).toMatch(/0\.42/);
    expect(warn.textContent).toMatch(/not a Nominara error/i);
  });

  it("STORY-091 s18 (FR-PA-07 boundary): 0.49 warns; 0.5 and 0.55 do not", async () => {
    for (const [stability, warns] of [[0.49, true], [0.5, false], [0.55, false]] as const) {
      const { unmount } = show({ stability });
      await screen.findByText(/Verbatim answer/i);
      expect(screen.queryByRole("note") !== null).toBe(warns);
      unmount();
    }
  });

  it("STORY-091 s13: an evidence span ending exactly at the text length IS quoted (half-open end), one past it is not", async () => {
    const mk = (end: number) => doc({ entities: [{ ...doc().entities[0]!, sentiment: { label: "positive", evidence_char_start: 0, evidence_char_end: end } }] });
    api.getResult.mockResolvedValue({ ok: true, wallet: null, data: mk(TEXT.length) });
    const first = show();
    await screen.findByText(/Verbatim answer/i);
    expect(screen.getByText("Acme CRM", { selector: "span.font-medium" }).closest("li")!.querySelector("p")!.textContent).toBe(`“${TEXT}”`);
    first.unmount();
    api.getResult.mockResolvedValue({ ok: true, wallet: null, data: mk(TEXT.length + 1) });
    show();
    await screen.findByText(/Verbatim answer/i);
    expect(screen.getByText("Acme CRM", { selector: "span.font-medium" }).closest("li")!.querySelector("p")).toBeNull();
  });

  it("STORY-091 s18: a stable prompt, or one with no stability window yet (null), shows no warning", async () => {
    for (const stability of [0.9, null, undefined]) {
      const { unmount } = show({ stability });
      await screen.findByText(/Verbatim answer/i);
      expect(screen.queryByRole("note")).toBeNull();
      unmount();
    }
  });

  it("STORY-091 s14: hostile engine text in entity labels, citations and the answer renders as text; no element or handler appears", async () => {
    const evil = '<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>';
    api.getResult.mockResolvedValue({
      ok: true, wallet: null,
      data: doc({
        raw_response: { text: `Try ${evil} Acme CRM` },
        highlight_map: [{ char_start: 5 + evil.length, char_end: 13 + evil.length, class: "brand-neutral", entity_id: "x" }],
        entities: [{ entity_type: "other", entity_id: null, label: evil, rank_position: null, position_class: "neutral_list", render: { form: "bare_text", attrs: [evil], score: 0 }, sentiment: { label: "neutral", evidence_char_start: 0, evidence_char_end: evil.length } }],
        citations: [{ slot_index: 1, domain: evil, path: "javascript:alert(1)", is_owned: false, is_competitor: false, source_class: evil }],
        flags: [evil],
      }),
    });
    const { baseElement } = show();
    await screen.findByText(/Verbatim answer/i);
    expect(baseElement.querySelector("img, script, iframe, object, embed, style")).toBeNull();
    for (const el of Array.from(baseElement.querySelectorAll("*"))) for (const a of Array.from(el.attributes)) expect(a.name).not.toMatch(/^on/);
    expect(baseElement.querySelector("a[href^='javascript']")).toBeNull();
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
    expect(answerOf(baseElement)).toBe(`Try ${evil} Acme CRM`);
  });

  it("STORY-091 s14: a result whose offsets exceed the text renders the text whole, with no mark and no error state", async () => {
    api.getResult.mockResolvedValue({ ok: true, wallet: null, data: doc({ highlight_map: [{ char_start: 0, char_end: 99_999, class: "brand-positive", entity_id: "e1" }], entities: [{ ...doc().entities[0]!, sentiment: { label: "positive", evidence_char_start: -4, evidence_char_end: 99_999 } }] }) });
    const { baseElement } = show();
    await screen.findByText(/Verbatim answer/i);
    expect(baseElement.querySelectorAll("mark")).toHaveLength(0);
    expect(answerOf(baseElement)).toBe(TEXT);
    expect(screen.queryByRole("alert")).toBeNull();
    // an evidence span that does not fit is not quoted (a slice from the end of the answer would be a false quote)
    expect(screen.getByText("Acme CRM", { selector: "span.font-medium" }).closest("li")!.querySelector("p")).toBeNull();
  });

  it("STORY-091 s14: a negative start with an end that IS inside the answer quotes nothing (-4 must not read the tail of the text)", async () => {
    for (const end of [TEXT.length - 2, TEXT.length, 10]) {
      api.getResult.mockResolvedValue({ ok: true, wallet: null, data: doc({ entities: [{ ...doc().entities[0]!, sentiment: { label: "positive", evidence_char_start: -4, evidence_char_end: end } }] }) });
      const { unmount } = show();
      await screen.findByText(/Verbatim answer/i);
      expect(screen.getByText("Acme CRM", { selector: "span.font-medium" }).closest("li")!.querySelector("p")).toBeNull();
      unmount();
    }
  });

  it("STORY-091 s14: when the flags say highlights are withheld, the answer shows whole without any mark, with the re-process note", async () => {
    api.getResult.mockResolvedValue({ ok: true, wallet: null, data: doc({ flags: ["highlights_withheld_normalizer_stale"] }) });
    const { baseElement } = show();
    await screen.findByText(/Verbatim answer/i);
    expect(baseElement.querySelectorAll("mark")).toHaveLength(0);
    expect(answerOf(baseElement)).toBe(TEXT);
    expect(screen.getByText("Highlights are unavailable until this answer is re-processed.")).toBeTruthy();
  });

  it("STORY-091 s14: without the withheld flag the marks render and there is no re-process note", async () => {
    const { baseElement } = show();
    await screen.findByText(/Verbatim answer/i);
    expect(baseElement.querySelectorAll("mark").length).toBeGreaterThan(0);
    expect(screen.queryByText(/Highlights are unavailable/)).toBeNull();
  });

  it("STORY-091 s2: an answer the engine refused to give is shown as a refusal (flag named), mentioned = No", async () => {
    api.getResult.mockResolvedValue({ ok: true, wallet: null, data: doc({ flags: ["engine_refused_to_answer"], metrics: { ...doc().metrics, brand_present: false, brand_rank_position: null } }) });
    show();
    await screen.findByText(/Verbatim answer/i);
    expect(screen.getByText("engine refused to answer")).toBeTruthy();
    expect(screen.getByText("Mentioned").nextElementSibling!.textContent).toBe("No");
  });

  it("STORY-091 s19: keyboard only: focus moves into the drawer, Tab stays inside it, Escape closes, and focus returns to the cell that opened it", async () => {
    function Harness() {
      const [id, setId] = useState<string | null>(null);
      return (
        <>
          <button type="button" onClick={() => setId("r1")}>open cell</button>
          <button type="button">outside</button>
          <LiveAnswerDrawer ws="w1" projectId="p1" projectSlug="acme" resultId={id} displacement={null} timeZone="UTC" onClose={() => setId(null)} />
        </>
      );
    }
    render(<QueryClientProvider client={new QueryClient()}><Harness /></QueryClientProvider>);
    const user = userEvent.setup();
    await user.tab();
    const opener = screen.getByRole("button", { name: "open cell" });
    expect(document.activeElement).toBe(opener);
    await user.keyboard("{Enter}");
    const dlg = await screen.findByRole("dialog");
    await screen.findByText(/Verbatim answer/i);
    await waitFor(() => expect(dlg.contains(document.activeElement)).toBe(true));
    for (let i = 0; i < 14; i++) {
      await user.tab();
      expect(dlg.contains(document.activeElement)).toBe(true); // never reaches "outside"
    }
    for (let i = 0; i < 14; i++) {
      await user.tab({ shift: true });
      expect(dlg.contains(document.activeElement)).toBe(true);
    }
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener)); // Radix restores focus on a zero-delay timer after unmount
  });
});
