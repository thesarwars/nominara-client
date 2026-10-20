import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PauseBadge } from "@/components/billing/PauseBadge";
import { pauseLabel } from "@/lib/billing/plan-change";

// STORY-077 AC5: "Paused-by-downgrade items are distinguishable from user-paused ones, and resume automatically on a later
// upgrade." The hazards: a downgrade pause that reads exactly like a person's pause (the customer cannot tell why tracking
// stopped), or a person's pause labelled as the plan's (they think an upgrade will bring it back).

afterEach(cleanup);

describe("STORY-077 AC5 · a downgrade pause is told apart from a person's pause", () => {
  it("pauseLabel: the marker decides, and only on a paused row", () => {
    expect(pauseLabel({ status: "paused", paused_by_downgrade_at: "2026-11-01T00:00:00.000Z" })).toBe("paused by plan change");
    expect(pauseLabel({ status: "paused", paused_by_downgrade_at: null })).toBe("paused");
    expect(pauseLabel({ status: "active", paused_by_downgrade_at: null })).toBeNull();
    // An older server sends no field: a paused row is a plain pause, never guessed to be the plan's.
    expect(pauseLabel({ status: "paused" })).toBe("paused");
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
    expect(plan.getAttribute("title")).toMatch(/resumes automatically.*upgrade/i);
    const mine = screen.getByText("paused");
    expect(mine.getAttribute("title") ?? "").not.toMatch(/upgrade/i);
    expect(screen.queryAllByText(/paused/)).toHaveLength(2);
  });
});
