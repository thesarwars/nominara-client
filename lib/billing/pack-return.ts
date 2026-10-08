// RED skeleton: behaviour lands in the implementation commit.
export interface PendingPack {
  ws: string;
  purchase_id: string;
  pack_key: string;
  credits: number;
  baseline: number;
  at: number;
}
export function settlement(_p: PendingPack, _available: number | undefined, _elapsedMs: number): "confirming" | "landed" | "slow" {
  return "confirming";
}
export function packReturnRedirect(_section: string, _search: Record<string, string | string[] | undefined>): string | null {
  return null;
}
