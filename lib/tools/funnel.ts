/**
 * The conversion funnel event (FR-TL-09: "six entry points, one conversion contract, one funnel event with a `tool_key`").
 *
 * PENDING: nominara-api serves no ingestion endpoint for funnel events, so nothing leaves the browser. The event is emitted
 * here, in-process, once per opening of the one conversion modal; a transport subscribes with `onFunnel` when the endpoint exists.
 */
export type FunnelEvent = { name: "tool_convert_opened"; tool_key: string };

type Listener = (e: FunnelEvent) => void;
const listeners = new Set<Listener>();

export function onFunnel(l: Listener): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export function emitFunnel(e: FunnelEvent): void {
  for (const l of [...listeners]) l(e);
}
