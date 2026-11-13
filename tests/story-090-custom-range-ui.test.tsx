import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomRangePicker } from "@/components/project/CustomRangePicker";
import { FilterBar } from "@/components/project/ProjectChrome";

/** STORY-090 AC8/AC9 (scenario 7): the custom range picker. Out-of-range dates are explained next to the field and cannot be applied; nothing is clamped. */
afterEach(cleanup);
const TODAY = "2026-10-27";

describe("STORY-090 AC9: the custom range picker", () => {
  it("scenario 7: the date inputs carry the retention bounds, and the bound is explained in words beside them", () => {
    render(<CustomRangePicker from="" to="" retentionDays={395} today={TODAY} onApply={vi.fn()} />);
    const from = screen.getByLabelText("From") as HTMLInputElement;
    const to = screen.getByLabelText("To") as HTMLInputElement;
    expect(from.min).toBe("2025-09-27");
    expect(from.max).toBe(TODAY);
    expect(to.max).toBe(TODAY);
    expect(screen.getByText(/Your plan keeps 395 days of history/)).toBeTruthy();
  });

  it("scenario 7: a start before the window is NOT clamped: the typed value stays, the field is invalid with the reason attached, and Apply is disabled", async () => {
    const onApply = vi.fn();
    render(<CustomRangePicker from="" to="" retentionDays={395} today={TODAY} onApply={onApply} />);
    const from = screen.getByLabelText("From") as HTMLInputElement;
    fireEvent.change(from, { target: { value: "2024-01-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-10-01" } });
    expect(from.value).toBe("2024-01-01");
    expect(from).toHaveAttribute("aria-invalid", "true");
    expect(from).toHaveAccessibleDescription(/the earliest date is 2025-09-27/);
    expect(screen.getByRole("button", { name: "Apply range" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Apply range" }));
    expect(onApply).not.toHaveBeenCalled();
  });

  it("scenario 7: a valid range applies exactly what was typed", async () => {
    const onApply = vi.fn();
    render(<CustomRangePicker from="" to="" retentionDays={395} today={TODAY} onApply={onApply} />);
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-09-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-10-01" } });
    expect(screen.getByLabelText("From")).not.toHaveAttribute("aria-invalid", "true");
    await userEvent.click(screen.getByRole("button", { name: "Apply range" }));
    expect(onApply).toHaveBeenCalledWith({ from: "2026-09-01", to: "2026-10-01" });
  });

  it("scenario 7: an unknown retention disables Apply and says the limit is not loaded, rather than assuming one", () => {
    render(<CustomRangePicker from="2026-09-01" to="2026-10-01" retentionDays={null} today={TODAY} onApply={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Apply range" })).toBeDisabled();
    expect(screen.getByRole("status").textContent).toMatch(/retention limit is not loaded/i);
  });
});

describe("STORY-090 AC8: the filter bar offers the custom range only where it is served", () => {
  const bar = (over: Partial<React.ComponentProps<typeof FilterBar>> = {}) => render(<FilterBar timeframe="30d" engines={[]} degraded={{}} retentionDays={395} today={TODAY} onChange={vi.fn()} {...over} />);

  it("until the API accepts a range the item stays disabled and says why, and the picker is never shown", async () => {
    bar({ customRange: false });
    await userEvent.click(screen.getByRole("button", { name: /Last 30 days/ }));
    const item = screen.getByRole("menuitem", { name: /Custom range/ });
    expect(item).toHaveAttribute("data-disabled");
    expect(item.textContent).toMatch(/Not available yet/);
    expect(screen.queryByLabelText("From")).toBeNull();
  });

  it("where it is served, choosing Custom shows the picker, and applying sends timeframe, from and to together in one change", async () => {
    const onChange = vi.fn();
    const { rerender } = bar({ customRange: true, onChange });
    await userEvent.click(screen.getByRole("button", { name: /Last 30 days/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: /Custom range/ }));
    expect(onChange).toHaveBeenLastCalledWith({ timeframe: "custom" });
    rerender(<FilterBar timeframe="custom" engines={[]} degraded={{}} retentionDays={395} today={TODAY} customRange onChange={onChange} />);
    const picker = screen.getByRole("group", { name: "Custom range" });
    fireEvent.change(within(picker).getByLabelText("From"), { target: { value: "2026-09-01" } });
    fireEvent.change(within(picker).getByLabelText("To"), { target: { value: "2026-10-01" } });
    await userEvent.click(within(picker).getByRole("button", { name: "Apply range" }));
    expect(onChange).toHaveBeenLastCalledWith({ timeframe: "custom", from: "2026-09-01", to: "2026-10-01" });
  });
});
