/**
 * DEMO ONLY. The demo backend's internal records for the surfaces whose served wire shape (derived in
 * lib/api/contract.ts) differs from what the demo screens were first built on. The demo routes map
 * these to the wire at the boundary (lib/demo/wire.ts); nothing outside lib/demo imports this file.
 */
import type { AuxCategory } from "@/lib/api/pending";
import type { ReportSection } from "@/lib/api/contract";

/** A displacement event (scoring-models §9, page-inventory §7). */
export interface DemoDisplacement {
  event_id: string;
  prompt_id: string;
  prompt_text: string;
  engine_key: string;
  detected_at: string;
  previous_at: string;
  impact_score: number;
  kind: "presence_lost" | "position_lost" | "class_downgrade" | "render_downgrade";
  before: { rank: number | null; position_class: string | null };
  after: { rank: number | null; position_class: string | null };
  takers: { label: string; rank: number | null; prominence: number; position_class: string }[];
  citation_gap: { url: string; held_by: string[]; note: string; scope?: "passage" | "outside_passage" | "answer" }[];
  concept_gap: { phrase: string; corpus_doc_ratio: number; absent_from: string }[];
  recovery_task_count: number;
  before_result_id: string;
  after_result_id: string;
  recovered_at: string | null;
}

export interface DemoAuxAudit {
  audit_id: string;
  project_id: string;
  /** Scheduled, onboarding and post-fix audits are free; only `manual` is priced (FR-AX-UI-06). */
  trigger: "scheduled" | "onboarding" | "post_fix" | "manual";
  scope: "full" | "public_surface";
  status: "running" | "completed" | "failed";
  completed_at: string | null;
  pages_crawled: number;
  aux_score: number | null;
  uncapped_score: number | null;
  /** True while any critical crawler-access finding is open: the score is capped at 72. */
  capped: boolean;
  delta: number | null;
  rule_version: string;
  categories: { category: AuxCategory; weight: number; subscore: number }[];
  /** Rules not run on an unverified domain — always named (FR-AX-UI-05). */
  excluded_rules: { rule_code: string; title: string }[];
  passed: string[];
  credits_charged: number;
  /** Pending: the manual re-audit price for this project's page count. */
  manual_price: { credits: number; pages: number };
  next_scheduled_at: string | null;
}

export type { ToolAuxFinding as DemoAuxFinding } from "@/lib/api/pending";

export interface DemoScheduledReport {
  id: string;
  label: string;
  project_ids: string[];
  sections: ReportSection[];
  cadence: "weekly" | "biweekly" | "monthly" | "quarterly";
  day: number;
  hour: number;
  format: "pdf" | "csv" | "both";
  recipients: string[];
  timeframe: "24h" | "7d" | "30d" | "90d";
  theme_id: string | null;
  paused: boolean;
  next_run_at: string | null;
  /** Every run is listed, including failures and cap skips — never silently dropped. */
  deliveries: { delivery_id: string; at: string; status: "sending" | "delivered" | "failed" | "skipped_cap" | "logged"; reason: string | null; recipients: number }[];
}

