import { ApiError } from "./errors";
import { COMPLETE_ERROR_COPY, REVIEW_FAILURE_COPY, REVIEW_FAILURE_UNKNOWN, URL_ERROR_COPY } from "@/lib/copy/task-review";

/** The API refuses anything longer than this (completeTaskRequestSchema). */
const MAX_URL = 2048;

export type PostUrlCheck = { ok: true; url: string } | { ok: false; message: string };

/**
 * A basic check before anything is sent, so a typo costs no round trip. It is only a courtesy: the API decides what is safe
 * (a private, loopback or non-http target is a 422 there). The message never echoes what was typed, which may hold a password.
 */
export function checkPostUrl(raw: string): PostUrlCheck {
  const value = raw.trim();
  if (!value) return { ok: false, message: URL_ERROR_COPY.empty };
  if (value.length > MAX_URL) return { ok: false, message: URL_ERROR_COPY.tooLong };
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return { ok: false, message: URL_ERROR_COPY.invalid };
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, message: URL_ERROR_COPY.scheme };
  if (u.username || u.password) return { ok: false, message: URL_ERROR_COPY.credentials };
  return { ok: true, url: value };
}

/** The 400 a seeding task answers when it is completed without a URL: the signal to ask for one. Any other 400 is not. */
export function needsPostUrl(e: unknown): boolean {
  if (!(e instanceof ApiError) || e.status !== 400) return false;
  const issues = e.problem.details?.issues;
  return Array.isArray(issues) && issues.some((i) => Array.isArray(i?.path) && i.path[0] === "url" && typeof i.message === "string" && i.message.startsWith("required"));
}

/** The words for a refused completion. Anything not specific to a post URL keeps the server's own message. */
export function completeErrorCopy(e: unknown): string {
  if (!(e instanceof ApiError)) return e instanceof Error ? e.message : "Something went wrong.";
  const d = e.problem.details;
  if (e.status === 422 && e.problem.code === "unsafe_target") return COMPLETE_ERROR_COPY.unsafeTarget;
  if (e.status === 409 && d?.reason === "no_source_domain") return COMPLETE_ERROR_COPY.noSourceDomain;
  if (e.status === 409 && d?.current_state === "in_review") return COMPLETE_ERROR_COPY.pending;
  if (e.status === 400 && e.problem.code === "validation_failed") return COMPLETE_ERROR_COPY.validation;
  return e.message;
}

/** The plain-language reason a check failed; an unknown reason is said to be unknown, not invented. */
export function failureCopy(reason: string | null): string {
  return reason !== null && reason in REVIEW_FAILURE_COPY ? REVIEW_FAILURE_COPY[reason as keyof typeof REVIEW_FAILURE_COPY] : REVIEW_FAILURE_UNKNOWN;
}
