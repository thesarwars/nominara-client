"use client";

/**
 * Browser side of the auth cookie exchange. Every call goes to the app's own /api/auth proxy,
 * never to the API origin (cookie-only sessions, no CORS).
 */
export interface AuthProblem {
  code: string;
  message: string;
  /** The problem's `details` (e.g. `methods` on step_up_required), so a caller can act on it. */
  details?: Record<string, unknown>;
}

const GENERIC = "Something went wrong, try again.";

/**
 * Plain-language message for an API problem response. The raw `message` (zod paths, "Unrecognized
 * key") is never shown; unexpected problems collapse to the generic line and the detail goes to the
 * dev console only.
 */
export function friendlyAuthError(problem: { code?: string; message?: string; details?: Record<string, unknown> } | null | undefined, status?: number): AuthProblem {
  const code = problem?.code ?? "internal_error";
  const reason = problem?.details?.reason;
  let message = GENERIC;
  if (code === "passkey_cancelled") message = problem?.message ?? GENERIC;
  else if (reason === "otp_invalid") message = "That code is incorrect or has expired. Request a new one.";
  else if (status === 429 || code === "rate_limited") message = "Too many attempts. Wait a few minutes and try again.";
  else if (code === "unauthenticated") message = "We could not sign you in. Try again, or use another method.";
  else if (reason === "oauth_failed") message = "Sign-in with that provider was not completed. Try again.";
  if (process.env.NODE_ENV !== "production" && message === GENERIC) console.debug("[auth] unexpected problem response", status, problem);
  return problem?.details ? { code, message, details: problem.details } : { code, message };
}

export async function authPost<T>(path: string, body?: unknown): Promise<{ ok: true; data: T } | { ok: false; error: AuthProblem }> {
  const res = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, error: friendlyAuthError(json?.error, res.status) };
  return { ok: true, data: json?.data as T };
}

import { IS_DEMO } from "@/lib/env";

export const DEMO = IS_DEMO;

/** Passkey sign-in (assertion only — passkeys are added after sign-in). Simulated in demo mode. */
export async function passkeyCeremony(): Promise<{ ok: true } | { ok: false; error: AuthProblem }> {
  const opts = await authPost<{ ceremony_id: string; options: Record<string, unknown> }>("passkey/options", { purpose: "assertion" });
  if (!opts.ok) return opts;
  let response: unknown = { id: "demo", rawId: "demo", type: "public-key", clientExtensionResults: {}, response: {} };
  if (!DEMO) {
    const PKC = window.PublicKeyCredential as unknown as { parseRequestOptionsFromJSON?: (o: unknown) => CredentialRequestOptions["publicKey"] };
    try {
      const cred = await navigator.credentials.get({ publicKey: PKC.parseRequestOptionsFromJSON!(opts.data.options) });
      response = (cred as unknown as { toJSON: () => unknown }).toJSON();
    } catch {
      return { ok: false, error: { code: "passkey_cancelled", message: "The passkey prompt was closed. Try again, or use another method." } };
    }
  }
  const v = await authPost("passkey/verify", { ceremony_id: opts.data.ceremony_id, response });
  return v.ok ? { ok: true } : v;
}

/** True when this browser can create a passkey (or the demo simulates it). */
export function passkeyCreateSupported(): boolean {
  if (IS_DEMO) return true;
  if (typeof window === "undefined") return false;
  const PKC = window.PublicKeyCredential as unknown as { parseCreationOptionsFromJSON?: unknown } | undefined;
  return typeof PKC?.parseCreationOptionsFromJSON === "function" && typeof navigator.credentials?.create === "function";
}

/** Step 1 of adding a passkey (session + step-up). The body is empty: the account is the session's own. */
export function passkeyAddOptions() {
  return authPost<{ ceremony_id: string; options: Record<string, unknown> }>("me/passkeys/options", {});
}

/** The browser prompt. Cancelling is not a failure worth a toast: it resolves to code `passkey_cancelled`. */
export async function passkeyCreateCredential(options: Record<string, unknown>): Promise<{ ok: true; response: unknown } | { ok: false; error: AuthProblem }> {
  if (IS_DEMO) return { ok: true, response: { id: "demo", rawId: "demo", type: "public-key", clientExtensionResults: {}, response: {} } };
  try {
    const PKC = window.PublicKeyCredential as unknown as { parseCreationOptionsFromJSON: (o: unknown) => CredentialCreationOptions["publicKey"] };
    const cred = await navigator.credentials.create({ publicKey: PKC.parseCreationOptionsFromJSON(options) });
    if (!cred) return { ok: false, error: { code: "passkey_cancelled", message: "The passkey prompt was closed. Nothing was added." } };
    return { ok: true, response: (cred as unknown as { toJSON: () => unknown }).toJSON() };
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === "InvalidStateError") return { ok: false, error: { code: "passkey_exists", message: "This device already has a passkey for Nominara. Use a different device or security key." } };
    if (name === "NotAllowedError" || name === "AbortError") return { ok: false, error: { code: "passkey_cancelled", message: "The passkey prompt was closed. Nothing was added." } };
    return { ok: false, error: { code: "passkey_unsupported", message: "This browser or device couldn’t create a passkey. Try another device or security key." } };
  }
}

/** Step 3: the API checks the attestation. Its refusal is deliberately uniform (bad attestation and taken credential look alike). */
export async function passkeyAddVerify(ceremonyId: string, response: unknown) {
  const r = await authPost("me/passkeys/verify", { ceremony_id: ceremonyId, response });
  if (!r.ok && r.error.code === "validation_failed") return { ok: false as const, error: { ...r.error, message: "That passkey couldn’t be added. If this device already has one saved for Nominara, try a different device or security key." } };
  return r;
}
