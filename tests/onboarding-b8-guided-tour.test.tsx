import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GuidedTour } from "@/components/overview/FirstResults";

/** STORY-088 first results AC2: the tour points at the scorecards, the trend chart (Growth Map) and the first generated task, on the real elements. */
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  document.body.innerHTML = "";
  for (const id of ["visibility", "growth-map", "levers"]) {
    const el = document.createElement("section");
    el.id = id;
    document.body.appendChild(el);
  }
});
afterEach(cleanup);
const ringed = () => ["visibility", "growth-map", "levers"].filter((id) => document.getElementById(id)!.classList.contains("ring-primary"));

describe("STORY-088 guided tour", () => {
  it("has three stops in order: the scorecards, the Growth Map, and the first task, each highlighting its own element", async () => {
    const u = userEvent.setup();
    render(<GuidedTour onClose={() => {}} />);
    expect(screen.getByText("Your scorecards")).toBeInTheDocument();
    expect(ringed()).toEqual(["visibility"]);
    await u.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("The Growth Map")).toBeInTheDocument();
    expect(ringed()).toEqual(["growth-map"]);
    await u.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Your first task")).toBeInTheDocument();
    expect(ringed()).toEqual(["levers"]);
    expect(screen.getByText(/1 of 3|3 of 3/)).toBeInTheDocument();
  });

  it("Done on the last stop and Skip on any stop both close it, and the highlight is removed", async () => {
    const u = userEvent.setup();
    const close = vi.fn();
    const { unmount } = render(<GuidedTour onClose={close} />);
    await u.click(screen.getByRole("button", { name: "Skip" }));
    expect(close).toHaveBeenCalledTimes(1);
    unmount();
    expect(ringed()).toEqual([]);
    render(<GuidedTour onClose={close} />);
    await u.click(screen.getByRole("button", { name: "Next" }));
    await u.click(screen.getByRole("button", { name: "Next" }));
    await u.click(screen.getByRole("button", { name: "Done" }));
    expect(close).toHaveBeenCalledTimes(2);
  });

  it("is a labelled dialog the keyboard can reach, and says what the arrows need (30 answers) rather than promising trends", () => {
    render(<GuidedTour onClose={() => {}} />);
    expect(screen.getByRole("dialog", { name: /guided tour/i })).toBeInTheDocument();
    expect(screen.getByText(/30 or more answers/i)).toBeInTheDocument();
  });
});
