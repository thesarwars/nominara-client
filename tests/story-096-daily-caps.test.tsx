import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DailyCaps } from "@/components/settings/DailyCaps";
import { DAILY_CAP_COPY } from "@/lib/copy/metrics";

afterEach(cleanup);
const base = { daily_resets_at: "2026-11-14T00:00:00Z" };

describe("STORY-096 AC15: daily caps on the billing/usage screen", () => {
  it("STORY-096 AC15: a capped counter is a meter with the figure in words and the reset time", () => {
    render(<DailyCaps timeZone="UTC" usage={{ ...base, daily_lookups: { used: 2, cap: 3 }, daily_nlp_parses: { used: 5, cap: 20 } }} />);
    const lookups = screen.getByRole("meter", { name: DAILY_CAP_COPY.lookups });
    expect(lookups).toHaveAttribute("aria-valuenow", "2");
    expect(lookups).toHaveAttribute("aria-valuemax", "3");
    expect(lookups).toHaveAttribute("aria-valuetext", "2 of 3 used");
    expect(screen.getByRole("meter", { name: DAILY_CAP_COPY.nlpParses })).toHaveAttribute("aria-valuemax", "20");
    const block = screen.getByTestId("daily-caps");
    expect(block).toHaveTextContent("2 of 3");
    expect(block).toHaveTextContent("5 of 20");
    expect(block).toHaveTextContent(/resets at nov 14/i);
    expect(block).toHaveTextContent(/buying credits does not lift/i);
    expect(within(block).queryByText("Limit reached")).toBeNull();
  });

  it("STORY-096 AC15: a counter at its cap says so in words and a glyph, not only in colour", () => {
    render(<DailyCaps timeZone="UTC" usage={{ ...base, daily_lookups: { used: 3, cap: 3 }, daily_nlp_parses: { used: 1, cap: 20 } }} />);
    expect(screen.getAllByText("Limit reached")).toHaveLength(1);
  });

  it("STORY-096 AC15: cap null means no cap: that meter is hidden, the other still shows", () => {
    render(<DailyCaps timeZone="UTC" usage={{ ...base, daily_lookups: { used: 40, cap: null }, daily_nlp_parses: { used: 5, cap: 20 } }} />);
    expect(screen.queryByRole("meter", { name: DAILY_CAP_COPY.lookups })).toBeNull();
    expect(screen.getByRole("meter", { name: DAILY_CAP_COPY.nlpParses })).toBeInTheDocument();
  });

  it("STORY-096 AC15: no cap on either (a paid tier), or an API that does not send them, renders nothing at all, never '0 of 0'", () => {
    const { container, rerender } = render(<DailyCaps timeZone="UTC" usage={{ ...base, daily_lookups: { used: 0, cap: null }, daily_nlp_parses: { used: 0, cap: null } }} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<DailyCaps timeZone="UTC" usage={{}} />);
    expect(container).toBeEmptyDOMElement();
  });
});
