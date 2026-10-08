/**
 * What an API key may be given from the UI. LEAST PRIVILEGE by default: the first preset is exactly
 * the API's own default (contracts/trust/api-key.schema.ts API_KEY_DEFAULT_PERMISSIONS), so a key
 * never silently inherits its creator's role. Nothing here is step-up-gated or owner-only: the API
 * refuses those for a key regardless, and offering them would only produce a refusal after the click.
 */
export const API_KEY_PRESETS = [
  { key: "read_only", label: "Read-only", permissions: ["workspace:read", "project:read", "tracking:read"] },
  { key: "read_and_scan", label: "Read and run scans", permissions: ["workspace:read", "project:read", "tracking:read", "tracking:trigger"] },
] as const satisfies readonly { key: string; label: string; permissions: readonly string[] }[];

export type ApiKeyPresetKey = (typeof API_KEY_PRESETS)[number]["key"];

/** Roles that hold `apikey:create` (permission-matrix.ts). The API is the authority; this only disables early. */
export const API_KEY_ROLES: readonly string[] = ["owner", "admin"];

/** The preset a key's permission set equals, if any; otherwise null (render a count). */
export function presetOf(permissions: readonly string[]): (typeof API_KEY_PRESETS)[number] | null {
  const set = new Set(permissions);
  return API_KEY_PRESETS.find((p) => p.permissions.length === set.size && p.permissions.every((x) => set.has(x))) ?? null;
}
