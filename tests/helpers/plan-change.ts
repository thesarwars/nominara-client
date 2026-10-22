import type { ApiResult } from "@/lib/api/contract";

/** Fixtures for the STORY-184 plan-change tests. Shapes follow contracts/billing/plan-change.schema.ts. */
export const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
export const fail = (status: number, code: string, details?: Record<string, unknown>, message = `server says ${code}`): ApiResult<never> =>
  ({ ok: false, status, error: { code, message, details, request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;

export const QUOTE = { proration_date: 1_790_000_000, amount_due_now: "81.25", currency: "usd" };

export const UPGRADE = {
  direction: "upgrade",
  current_plan_key: "growth",
  target_plan_key: "business",
  billing_interval: "monthly",
  effective: "immediate",
  effective_at: null,
  amount_due_now: "81.25",
  currency: "usd",
  quote: QUOTE,
  credit_estimate: { basis: "estimate", top_up_now: 1234, grant_at_next_cycle: 3000 },
  purchased_credits_kept: true,
  exceeds: [],
  blocked_by: null,
};

export const DOWNGRADE = {
  direction: "downgrade",
  current_plan_key: "growth",
  target_plan_key: "starter",
  billing_interval: "monthly",
  effective: "period_end",
  effective_at: "2026-11-01T00:00:00.000Z",
  amount_due_now: "0.00",
  currency: "usd",
  quote: null,
  credit_estimate: { basis: "estimate", top_up_now: 0, grant_at_next_cycle: 450 },
  purchased_credits_kept: true,
  exceeds: [],
  blocked_by: null,
};

export const PROJECT_EXCESS = {
  kind: "structural",
  key: "projects.max",
  limit: 1,
  current: 3,
  excess: 2,
  effect: "paused_at_period_end",
  items: [
    { id: "00000000-0000-4000-8000-000000000002", name: "Newest project" },
    { id: "00000000-0000-4000-8000-000000000001", name: "Middle project" },
  ],
};

/** STORY-077: §14 pauses projects and prompts at the cut-over; seats, competitors and API keys must be reduced first. */
export const PROMPT_EXCESS = {
  kind: "structural",
  key: "prompts.max_per_project",
  project_id: "00000000-0000-4000-8000-000000000003",
  limit: 30,
  current: 35,
  excess: 5,
  effect: "paused_at_period_end",
};
export const SEAT_EXCESS = { kind: "structural", key: "seats.max", limit: 3, current: 5, excess: 2, effect: "must_reduce" };

export const SUBSCRIPTION = {
  plan_key: "growth",
  billing_interval: "monthly",
  status: "active",
  provider: "stripe",
  current_period_start: "2026-10-01T00:00:00.000Z",
  current_period_end: "2026-11-01T00:00:00.000Z",
  trial_ends_at: null,
  cancel_at_period_end: false,
  seats_purchased: 1,
  projects_purchased: 0,
  pending_plan_change: null,
};
