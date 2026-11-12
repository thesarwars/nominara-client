import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Displacement } from "@/lib/api/contract";
import { DisplacementCard } from "@/components/competitors/DisplacementCard";

/**
 * STORY-057 AC3 (display only, owner decision 99i): the citation gap is the whole answer's; each entry may carry a scope
 * label, and the card says which engines locate the passage. AC7: the recovery plan's task count is on the control.
 */
const base: Displacement = {
  id: "d1", project_id: "p1", prompt_id: "pr1", engine_key: "google_aio", detected_at: "2026-10-01T10:00:00Z", kind: "presence_lost", before_result_id: "r0", after_result_id: "r1",
  before_position: 2, after_position: null, before_position_class: "ranked", after_position_class: null,
  takers: [{ entity_label: "Rival", entity_id: null, is_tracked: true, position: 1, prominence: 0.9, position_class: "recommendation", citations: [] }],
  citation_gap: [
    { url: "https://g2.com/x", domain: "g2.com", source_class: "review_marketplace", held_by: ["Rival"], brand_present: false, scope: "passage" },
    { url: "https://reddit.com/r/crm", domain: "reddit.com", source_class: "community_forum", held_by: ["Rival"], brand_present: false, scope: "outside_passage" },
    { url: "https://capterra.com/y", domain: "capterra.com", source_class: "review_marketplace", held_by: ["Rival"], brand_present: false, scope: "answer" },
    { url: "https://trustpilot.com/z", domain: "trustpilot.com", source_class: "review_marketplace", held_by: ["Rival"], brand_present: false },
  ],
  concept_gap: [], impact_score: 80, recovered_at: null, dismissed_at: null, task_id: null, recovery_task_count: 3, passage_scoped_engines: ["google_aio", "google_ai_mode"], data_source: "live",
};
const noop = () => undefined;
const card = (d: Displacement) => render(<DisplacementCard d={d} promptText="best crm" slug="acme" highlighted={false} planCreated={false} busy={false} timeZone="UTC" onPlan={noop} onCompare={noop} onDismiss={noop} />);
const item = (domain: string) => screen.getByText(domain).closest("li")!;
afterEach(cleanup);

describe("STORY-057 citation-gap scope labels", () => {
  it("STORY-057-3a: a source cited in the passage naming the competitor says so; one cited elsewhere in the answer says that", () => {
    card(base);
    expect(within(item("g2.com")).getByText(/cited in the passage naming the competitor/i)).toBeTruthy();
    expect(within(item("reddit.com")).getByText(/cited elsewhere in the answer/i)).toBeTruthy();
  });

  it("STORY-057-3b: an entry scoped 'answer' or with no scope carries no passage label (absent means the whole answer)", () => {
    card(base);
    for (const d of ["capterra.com", "trustpilot.com"]) expect(item(d).textContent).not.toMatch(/passage|elsewhere/i);
  });

  it("STORY-057-3c: the card names the engines whose passage-level precision is sharper, by display name, and says the gap is the whole answer's", () => {
    card(base);
    const note = screen.getByText(/sources are labelled by where they're cited/i);
    expect(note.textContent).toMatch(/AI Overviews and AI Mode/);
    expect(note.textContent).not.toMatch(/google_aio|google_ai_mode/);
    expect(note.textContent).toMatch(/whole answer/i);
  });

  it("STORY-057-3d: with no passage-scoped engine in the list the note is not shown", () => {
    card({ ...base, passage_scoped_engines: [], citation_gap: base.citation_gap.map(({ scope: _s, ...g }) => g) });
    expect(screen.queryByText(/labelled by where they're cited/i)).toBeNull();
  });

  it("STORY-057-3e: a card whose own engine is not passage-scoped has no note, even when the feed lists scoped engines", () => {
    card({ ...base, engine_key: "claude" });
    expect(screen.queryByText(/labelled by where they're cited/i)).toBeNull();
  });
});

describe("STORY-057 recovery plan", () => {
  it("STORY-057-7: the recovery plan control states the task count before the click", () => {
    card(base);
    expect(screen.getByRole("button", { name: "Create recovery plan (3 tasks)" })).toBeTruthy();
  });
});
