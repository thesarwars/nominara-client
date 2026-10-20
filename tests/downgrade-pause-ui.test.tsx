import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PauseBadge } from "@/components/billing/PauseBadge";
import { pauseLabel } from "@/lib/billing/plan-change";
import { PLAN_CHANGE_COPY } from "@/lib/copy/metrics";

// STORY-077 AC5: "Paused-by-downgrade items are distinguishable from user-paused ones, and resume automatically on a later
// upgrade." The hazards: a downgrade pause that reads exactly like a person's pause (the customer cannot tell why tracking
// stopped), or a person's pause labelled as the plan's (they think an upgrade will bring it back).

afterEach(cleanup);

describe("STORY-077 AC5 · a downgrade pause is told apart from a person's pause", () => {
  it("pauseLabel: the marker decides, and only on a paused row", () => {
    // The words come from lib/copy, in one place, not from a literal repeated in each component.
    expect(pauseLabel({ status: "paused", paused_by_downgrade_at: "2026-11-01T00:00:00.000Z" })).toBe(PLAN_CHANGE_COPY.pausedByPlanLabel);
    expect(pauseLabel({ status: "paused", paused_by_downgrade_at: null })).toBe(PLAN_CHANGE_COPY.pausedByPersonLabel);
    expect(pauseLabel({ status: "active", paused_by_downgrade_at: null })).toBeNull();
    // An older server sends no field: a paused row is a plain pause, never guessed to be the plan's.
    expect(pauseLabel({ status: "paused" })).toBe(PLAN_CHANGE_COPY.pausedByPersonLabel);
  });

  it("the badge for a downgrade pause names the plan change and says it resumes on upgrade; a person's pause says neither", () => {
    render(
      <>
        <PauseBadge status="paused" paused_by_downgrade_at="2026-11-01T00:00:00.000Z" />
        <PauseBadge status="paused" paused_by_downgrade_at={null} />
        <PauseBadge status="active" paused_by_downgrade_at={null} />
      </>,
    );
    const plan = screen.getByText("paused by plan change");
    // Not a tooltip only: keyboard, touch and screen-reader users get the explanation as the badge's DESCRIPTION.
    const describedBy = plan.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    const description = document.getElementById(describedBy!);
    expect(description?.textContent).toMatch(/data is kept/i);
    expect(description?.textContent).toMatch(/resumes automatically.*upgrade/i);
    expect(description?.textContent).toBe(PLAN_CHANGE_COPY.pausedByPlanExplain);
    const mine = screen.getByText("paused");
    expect(mine.getAttribute("title") ?? "").not.toMatch(/upgrade/i);
    expect(screen.queryAllByText(/paused/)).toHaveLength(2);
  });
});
