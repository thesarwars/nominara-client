import type { Problem } from "@/lib/api/contract";

export type SseEvent = { event: string; data: unknown };

/**
 * POSTs to the tool SSE relay and yields events as they land. A non-stream response (402, 409, 429)
 * is returned as a problem instead, so the caller can render the in-place remedy.
 */
export async function streamTool(tool: "visibility-scan" | "prompt-research-run", body: unknown, confirmedCredits: number, onEvent: (e: SseEvent) => void, signal?: AbortSignal): Promise<{ ok: true } | { ok: false; status: number; problem: Problem }> {
  const res = await fetch(`/api/stream/tools/${tool}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-nominara-confirmed-credits": String(confirmedCredits), "idempotency-key": `${tool}-${crypto.randomUUID()}` },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.headers.get("content-type")?.includes("text/event-stream") || !res.body) {
    const json = (await res.json().catch(() => null)) as { error?: Problem } | null;
    return { ok: false, status: res.status, problem: json?.error ?? { code: "internal_error", message: `Request failed (${res.status}).`, request_id: "" } };
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (chunk.startsWith(":")) continue;
      const event = /^event: (.*)$/m.exec(chunk)?.[1] ?? "message";
      const data = /^data: (.*)$/m.exec(chunk)?.[1];
      onEvent({ event, data: data ? JSON.parse(data) : null });
    }
  }
  return { ok: true };
}
