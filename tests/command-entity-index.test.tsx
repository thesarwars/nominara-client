import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiResult } from "@/lib/api/contract";

vi.mock("@/lib/api/command", () => ({ getCommandEntities: vi.fn(), executeCommand: vi.fn() }));

import * as command from "@/lib/api/command";
import { buildIndex, keepEntityIndexFresh, searchIndex, useEntityIndex } from "@/lib/command/entity-index";
import { qk } from "@/lib/query/keys";

const id = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const none = { project: false, competitor: false, prompt: false, tool_run: false };
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, data, wallet: null }) as ApiResult<T>;

afterEach(() => vi.clearAllMocks());

describe("STORY-085 scenario 3 · the index is bounded (AC3)", () => {
  it("STORY-085 scenario 3: the client keeps at most limit_per_kind entries of each kind, and says which kinds were cut", () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ kind: "prompt" as const, id: id(i), name: `prompt number ${i}`, project_id: id(9000) }));
    const index = buildIndex({ entities: many, limit_per_kind: 200, truncated: { ...none, prompt: true } });
    expect(index.entries.filter((e) => e.kind === "prompt")).toHaveLength(200);
    expect(index.truncated.prompt).toBe(true);
    expect(index.truncated.project).toBe(false);
  });

  it("STORY-085 scenario 3: a hit is found among a full index (four kinds at the bound) without scanning the world per keystroke", () => {
    const kinds = ["project", "competitor", "prompt", "tool_run"] as const;
    const entities = kinds.flatMap((kind, k) => Array.from({ length: 200 }, (_, i) => ({ kind, id: id(k * 1000 + i), name: `${kind} item ${i} zebra${i}`, project_id: null })));
    const index = buildIndex({ entities, limit_per_kind: 200, truncated: none });
    const hits = searchIndex(index, "competitor item 7 zebra7");
    expect(hits[0]?.kind).toBe("competitor");
    expect(hits[0]?.name).toBe("competitor item 7 zebra7");
  });
});

describe("STORY-085 AC3 · fetched once per session", () => {
  it("STORY-085 AC3: the index is read once for the session, however often the bar opens and closes", async () => {
    vi.mocked(command.getCommandEntities).mockResolvedValue(ok({ entities: [], limit_per_kind: 200, truncated: none }) as never);
    const qc = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const first = renderHook(() => useEntityIndex("ws1"), { wrapper });
    await waitFor(() => expect(first.result.current.data).toBeDefined());
    first.unmount();
    const second = renderHook(() => useEntityIndex("ws1"), { wrapper });
    await waitFor(() => expect(second.result.current.data).toBeDefined());
    expect(command.getCommandEntities).toHaveBeenCalledTimes(1);
  });

  it("STORY-085 AC3: a failed read is not an empty workspace: the hook reports the error, it never invents an empty index", async () => {
    vi.mocked(command.getCommandEntities).mockResolvedValue({ ok: false, status: 503, error: { code: "degraded", message: "down", request_id: "" }, wallet: null } as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const r = renderHook(() => useEntityIndex("ws1"), { wrapper });
    await waitFor(() => expect(r.result.current.isError).toBe(true));
    expect(r.result.current.data).toBeUndefined();
  });
});

describe("STORY-085 scenario 4 · the index is invalidated by a mutation of each kind", () => {
  const stale = (qc: QueryClient) => qc.getQueryState(qk.commandEntities("ws1"))?.isInvalidated === true;
  const seeded = () => {
    const qc = new QueryClient();
    keepEntityIndexFresh(qc);
    qc.setQueryData(qk.commandEntities("ws1"), { entities: [], limit_per_kind: 200, truncated: none });
    return qc;
  };

  it.each([
    ["a project", (qc: QueryClient) => qc.invalidateQueries({ queryKey: qk.projects("ws1") })],
    ["a competitor", (qc: QueryClient) => qc.invalidateQueries({ queryKey: qk.competitors("ws1", "p1") })],
    ["a prompt", (qc: QueryClient) => qc.invalidateQueries({ queryKey: qk.prompts("ws1", "p1") })],
    ["a tool run", (qc: QueryClient) => qc.invalidateQueries({ queryKey: qk.toolRuns("ws1") })],
  ])("STORY-085 scenario 4: mutating %s invalidates the index, even when no list of that kind is cached", async (_kind, mutate) => {
    const qc = seeded();
    expect(stale(qc)).toBe(false);
    await mutate(qc);
    expect(stale(qc)).toBe(true);
  });

  it("STORY-085 scenario 4: an unrelated mutation leaves the index alone (no blanket refetch)", async () => {
    const qc = seeded();
    await qc.invalidateQueries({ queryKey: qk.tasks("ws1", "p1") });
    await qc.invalidateQueries({ queryKey: qk.wallet("ws1") });
    expect(stale(qc)).toBe(false);
  });

  it("STORY-085 scenario 4: another workspace's mutation never touches this workspace's index", async () => {
    const qc = seeded();
    await qc.invalidateQueries({ queryKey: qk.projects("ws2") });
    expect(stale(qc)).toBe(false);
  });
});
