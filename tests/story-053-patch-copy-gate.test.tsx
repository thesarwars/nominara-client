import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PatchBlock } from "@/components/patch/PatchBlock";
import { useToasts } from "@/components/feedback/toast";
import type { Patch } from "@/lib/api/pending";

/**
 * STORY-053 AC4: "A patch touching a compliance, metric, or pricing value sets the review flag and renders an accuracy warning, and
 * the copy control requires an acknowledgement first." The API half (the flag and its reason) is met; this is the interface half:
 * the PatchBlock copy button is gated by the acknowledgement checkbox. "Copied" is observed at the clipboard, not at a toast.
 */
const patch = (over: Partial<Patch> = {}): Patch => ({
  patch_id: "pt1", kind: "jsonld", target: "https://acme.test/pricing", content: '{"@type":"Product","offers":{"price":"29"}}', content_before_hash: "sha256:abc", page_matches: true,
  requires_human_review: true, review_reason: "Contains a price. Only publish it if it is current.", explanation: "Adds the Product block.", ...over,
});
let written: string[] = [];
beforeEach(() => {
  written = [];
  useToasts.setState({ toasts: [] });
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn(async (t: string) => void written.push(t)) } });
});
afterEach(cleanup);
const copyBtn = () => screen.getByRole("button", { name: /Copy patch/ });

describe("STORY-053 AC4: the copy control requires the acknowledgement", () => {
  it("STORY-053 AC4: a claim-bearing patch shows its accuracy warning and the Copy control is disabled until the box is ticked", async () => {
    render(<PatchBlock patch={patch()} />);
    expect(screen.getByText("Contains a price. Only publish it if it is current.")).toBeInTheDocument();
    expect(copyBtn()).toBeDisabled();
    await userEvent.click(copyBtn());
    expect(written).toEqual([]);
    await userEvent.click(screen.getByRole("checkbox", { name: /checked these values are accurate/ }));
    expect(copyBtn()).toBeEnabled();
    await userEvent.click(copyBtn());
    expect(written).toEqual(['{"@type":"Product","offers":{"price":"29"}}']);
  });

  it("STORY-053 AC4: un-ticking the box closes the gate again, and the gate can be passed from the keyboard alone", async () => {
    render(<PatchBlock patch={patch()} />);
    const box = screen.getByRole("checkbox", { name: /checked these values are accurate/ });
    box.focus();
    await userEvent.keyboard(" ");
    expect(box).toBeChecked();
    expect(copyBtn()).toBeEnabled();
    await userEvent.keyboard(" ");
    expect(box).not.toBeChecked();
    expect(copyBtn()).toBeDisabled();
    await userEvent.click(copyBtn());
    expect(written).toEqual([]);
  });

  it("STORY-053 AC4: the gate tells a keyboard or screen-reader user why Copy is disabled", () => {
    render(<PatchBlock patch={patch()} />);
    expect(copyBtn().getAttribute("title")).toMatch(/Confirm the values first/);
  });

  it("STORY-053 AC4: a review reason that is absent still gates, with the default warning, rather than letting the copy through", () => {
    render(<PatchBlock patch={patch({ review_reason: null })} />);
    expect(screen.getByText(/Confirm the values are accurate before publishing/)).toBeInTheDocument();
    expect(copyBtn()).toBeDisabled();
  });

  it("STORY-053 AC4 (the control case): a patch that makes no claim has no checkbox and copies at once", async () => {
    render(<PatchBlock patch={patch({ requires_human_review: false, review_reason: null })} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(copyBtn()).toBeEnabled();
    await userEvent.click(copyBtn());
    expect(written).toHaveLength(1);
  });
});
