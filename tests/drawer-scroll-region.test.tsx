import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { Drawer } from "@/components/ui/Drawer";

afterEach(cleanup);

describe("shared Drawer: the scrolling body is keyboard reachable (axe scrollable-region-focusable)", () => {
  it("the scroll container is a named, focusable region, reachable by Tab from the close button, and holds the content", async () => {
    render(
      <Drawer open onOpenChange={() => {}} title="Answer" footer={<button type="button">Act</button>}>
        <p>body text</p>
      </Drawer>,
    );
    const region = screen.getByRole("region", { name: "Answer content" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(region).toHaveTextContent("body text");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    screen.getByRole("button", { name: "Close" }).focus();
    await userEvent.tab();
    expect(region).toHaveFocus();
  });
});
