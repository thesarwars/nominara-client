import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DeliveryStatusLine, scheduleRefetchInterval, SENDING_POLL_MS } from "@/components/reports/DeliveryStatus";

describe("scheduled-report delivery status", () => {
  it("renders sending as a neutral, labelled in-progress state", () => {
    const { container } = render(<DeliveryStatusLine status="sending" recipients={2} />);
    expect(screen.getByRole("status", { name: "Sending" })).toHaveTextContent("Sending…");
    expect(container.innerHTML).not.toContain("critical");
  });
  it.each([
    ["delivered", "delivered to 2", false],
    ["logged", "logged for 2", false],
    ["failed", "failed", true],
    ["skipped_cap", "skipped — export cap", true],
  ])("renders %s", (status, text, critical) => {
    const { container } = render(<DeliveryStatusLine status={status} recipients={2} />);
    expect(container).toHaveTextContent(text);
    expect(container.innerHTML.includes("text-critical")).toBe(critical);
  });
  it("renders an unknown future status neutral, never as failed", () => {
    const { container } = render(<DeliveryStatusLine status="queued_v2" recipients={2} />);
    expect(container).toHaveTextContent("status unknown");
    expect(container).not.toHaveTextContent(/failed/);
    expect(container.innerHTML).not.toContain("text-critical");
  });
  it("polls only while a delivery is sending", () => {
    const d = (status: string) => ({ deliveries: [{ status }] });
    expect(scheduleRefetchInterval([d("delivered"), d("sending")])).toBe(SENDING_POLL_MS);
    expect(scheduleRefetchInterval([d("delivered"), d("failed")])).toBe(false);
    expect(scheduleRefetchInterval([{ deliveries: [] }])).toBe(false);
    expect(scheduleRefetchInterval(undefined)).toBe(false);
  });
});
