/**
 * THE one enumeration of the command bar's canonical intents in this codebase (FR-NL-03: "the only place it is enumerated").
 * The local grammar (`lib/command/grammar.ts`) is keyed `Record<CommandIntent, …>` off this list, so an intent added here without a rule
 * is a compile error. It is checked against the served contract's own intent type below: an intent the API adds or drops stops
 * compiling here, instead of drifting. Nothing in this codebase counts the members, and `unresolved` is deliberately absent: it is the
 * lack of an intent, never an action.
 */
import type { CommandIntent } from "@/lib/api/contract";

export const COMMAND_INTENTS = [
  "filter_find",
  "compare",
  "navigate",
  "run_visibility_scan",
  "run_prompt_research",
  "run_competitor_finder",
  "run_aux_audit",
  "run_deep_scan",
  "create_project",
  "create_task",
  "show_tasks",
  "build_report",
  "explain_metric",
  "invite_member",
] as const satisfies readonly CommandIntent[];

export type { CommandIntent };

/** Compile-time completeness: the list names every intent the served contract names. */
type Missing = Exclude<CommandIntent, (typeof COMMAND_INTENTS)[number]>;
export const INTENTS_ARE_COMPLETE: [Missing] extends [never] ? true : never = true;
