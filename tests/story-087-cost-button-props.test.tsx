import { cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { CostButton } from "@/components/cost/CostButton";

/** STORY-087 Cost AC1: the options CostButton gained so that every existing priced control could adopt it without changing its words. */
afterEach(cleanup);

describe("STORY-087 Cost AC1: CostButton keeps each control's own wording", () => {
  it("STORY-087 Cost AC1: a separator, a suffix and a free price read as the screens always wrote them", () => {
    render(<CostButton credits={10} separator=" — " suffix="≤25 pages">Full audit</CostButton>);
    expect(screen.getByRole("button", { name: "Full audit — 10 credits · ≤25 pages" })).toBeInTheDocument();
    cleanup();
    render(<CostButton credits={0} separator=" — ">Check</CostButton>);
    expect(screen.getByRole("button", { name: "Check — free" })).toBeInTheDocument();
  });

  it("STORY-087 Cost AC1: an unknown price says why, disables the control, and is never worded as free", () => {
    render(<CostButton credits={null} separator=" — " unpriced="calculating price…">Run</CostButton>);
    const b = screen.getByRole("button", { name: "Run — calculating price…" });
    expect(b).toBeDisabled();
    expect(b.textContent).not.toMatch(/free/i);
  });

  it("STORY-087 Cost AC1: while busy the label is the busy text and claims no price; the ref reaches the button", () => {
    const ref = createRef<HTMLButtonElement>();
    render(<CostButton ref={ref} credits={10} busy="Scanning…">Run</CostButton>);
    expect(screen.getByRole("button", { name: "Scanning…" })).toBe(ref.current);
  });
});
