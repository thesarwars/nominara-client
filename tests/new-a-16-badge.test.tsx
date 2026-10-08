import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DemoDataBadge } from "@/components/ui/DemoDataBadge";
import { markDemo } from "@/lib/api/errors";

afterEach(cleanup);

describe("NEW-A-16: the Demo-data badge", () => {
  it("NEW-A-16-11: shows glyph + words (never colour only) for data marked demo, and nothing for live data", () => {
    const demo = markDemo([{ a: 1 }]);
    const { container, rerender } = render(<DemoDataBadge data={demo} />);
    expect(screen.getByText(/Demo data/)).toBeInTheDocument();
    expect(container.querySelector("svg")).not.toBeNull();
    rerender(<DemoDataBadge data={[{ a: 1 }]} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<DemoDataBadge data={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
