import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { RecentExports, type RecentExport } from "@/components/reports/RecentExports";
import { EXPORT_NOT_SAVED, exportFailureBody, openDownload } from "@/components/reports/exportDownload";

afterEach(cleanup);

const row = (over: Partial<RecentExport> = {}): RecentExport => ({ export_id: "e1", filename: "hubspot-crm-30d.pdf", format: "pdf", at: "2026-10-27T12:00:00Z", download_url: "https://api.nominara.test/v1/exports/e1/download", link_revoked_at: null, ...over });

describe("STORY-180 AC4: the export download", () => {
  it("STORY-180 AC4: opens the app-origin download route for the export id (the API host never sees the browser)", () => {
    const assign = vi.fn();
    openDownload("0b9d3c1e-1111-4222-8333-444455556666", assign);
    expect(assign).toHaveBeenCalledExactlyOnceWith("/api/exports/0b9d3c1e-1111-4222-8333-444455556666/download");
  });

  it("STORY-180 AC4: an id that is not one path segment is refused, nothing is navigated", () => {
    const assign = vi.fn();
    expect(() => openDownload("../x", assign)).toThrow();
    expect(() => openDownload("data:application/pdf;base64,AAAA", assign)).toThrow();
    expect(assign).not.toHaveBeenCalled();
  });

  it("STORY-180 AC4: a 503 degraded export says the report could not be saved, and names no charge", () => {
    const e = new ApiError(503, { code: "degraded", message: "storage unavailable", request_id: "r" } as never);
    expect(exportFailureBody(e)).toBe("The report couldn't be saved. Try again.");
    expect(EXPORT_NOT_SAVED).toBe("The report couldn't be saved. Try again.");
  });

  it("STORY-180 AC4: any other failure keeps the server's own message", () => {
    expect(exportFailureBody(new ApiError(429, { code: "quota_exceeded", message: "You've used all 3 PDF exports this cycle.", request_id: "r" } as never))).toBe("You've used all 3 PDF exports this cycle.");
    expect(exportFailureBody(new Error("boom"))).toBe("boom");
  });
});

describe("STORY-180 AC4: Revoke link in the reports history", () => {
  it("STORY-180 AC4: a role without agency:branding sees no Revoke link action", () => {
    render(<RecentExports exports={[row()]} canRevoke={false} tz="UTC" onRevoke={vi.fn()} />);
    expect(screen.getByText("hubspot-crm-30d.pdf")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /revoke link/i })).toBeNull();
  });

  it("STORY-180 AC4: revoking asks for confirmation first, and only the confirm calls the API", () => {
    const onRevoke = vi.fn();
    render(<RecentExports exports={[row()]} canRevoke tz="UTC" onRevoke={onRevoke} />);
    fireEvent.click(screen.getByRole("button", { name: /revoke link/i }));
    expect(onRevoke).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^revoke link$/i }));
    expect(onRevoke).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ export_id: "e1" }));
  });

  it("STORY-180 AC4: cancelling the confirmation revokes nothing", () => {
    const onRevoke = vi.fn();
    render(<RecentExports exports={[row()]} canRevoke tz="UTC" onRevoke={onRevoke} />);
    fireEvent.click(screen.getByRole("button", { name: /revoke link/i }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /cancel/i }));
    expect(onRevoke).not.toHaveBeenCalled();
  });

  it("STORY-180 AC4: a revoked link reads 'Revoked <date>' with a glyph and offers no second revoke", () => {
    render(<RecentExports exports={[row({ link_revoked_at: "2026-10-27T13:30:00Z" })]} canRevoke tz="UTC" onRevoke={vi.fn()} />);
    expect(screen.getByText(/^Revoked /)).toHaveTextContent("Revoked Oct 27, 13:30");
    expect(screen.queryByRole("button", { name: /revoke link/i })).toBeNull();
  });

  it("STORY-180 AC4: no exports, nothing rendered", () => {
    const { container } = render(<RecentExports exports={[]} canRevoke tz="UTC" onRevoke={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
