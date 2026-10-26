/** DEMO ONLY. STORY-031 AC11 — GET /v1/engines/status: every engine active with a closed breaker (the demo has no vendor outages). */
import type { EngineStatus } from "@/lib/api/contract";
import { ENGINE_KEYS } from "@/lib/engines";
import { json, type Route } from "../http";

export const engineRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/engines\/status$/,
    () => {
      const body: EngineStatus = {
        engines: ENGINE_KEYS.map((engine_key) => ({
          engine_key,
          status: "active",
          circuit_state: "closed",
          unavailable_since: null,
          window_minutes: 60,
          attempts: 0,
          successes: 0,
          blocks: 0,
          timeouts: 0,
          rate_limited: 0,
          p50_latency_ms: null,
          p95_latency_ms: null,
        })),
        generated_at: new Date().toISOString(),
      };
      return json(body, 200, { "cache-control": "private, max-age=30" });
    },
  ],
];
