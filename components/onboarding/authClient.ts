"use client";

/**
 * Browser side of the auth cookie exchange. Every call goes to the app's own /api/auth proxy,
 * never to the API origin (cookie-only sessions, no CORS).
 */
export interface AuthProblem {
  code: string;
  message: string;
}

export async function authPost<T>(path: string, body?: unknown): Promise<{ ok: true; data: T } | { ok: false; error: AuthProblem }> {
  const res = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, error: (json?.error as AuthProblem) ?? { code: "internal_error", message: "Something went wrong. Try again." } };
  return { ok: true, data: json?.data as T };
}

import { IS_DEMO } from "@/lib/env";

export const DEMO = IS_DEMO;

/** WebAuthn through the browser's JSON helpers; simulated in demo mode. */
export async function passkeyCeremony(purpose: "assertion" | "registration", email?: string): Promise<{ ok: true } | { ok: false; error: AuthProblem }> {
  const opts = await authPost<{ ceremony_id: string; options: Record<string, unknown> }>("passkey/options", purpose === "registration" ? { purpose, email } : { purpose });
  if (!opts.ok) return opts;
  let response: unknown = { id: "demo", rawId: "demo", type: "public-key", clientExtensionResults: {}, response: {} };
  if (!DEMO) {
    const PKC = window.PublicKeyCredential as unknown as {
      parseRequestOptionsFromJSON?: (o: unknown) => CredentialRequestOptions["publicKey"];
      parseCreationOptionsFromJSON?: (o: unknown) => CredentialCreationOptions["publicKey"];
    };
    try {
      const cred =
        purpose === "assertion"
          ? await navigator.credentials.get({ publicKey: PKC.parseRequestOptionsFromJSON!(opts.data.options) })
          : await navigator.credentials.create({ publicKey: PKC.parseCreationOptionsFromJSON!(opts.data.options) });
      response = (cred as unknown as { toJSON: () => unknown }).toJSON();
    } catch {
      return { ok: false, error: { code: "passkey_cancelled", message: "The passkey prompt was closed. Try again, or use another method." } };
    }
  }
  const v = await authPost("passkey/verify", { ceremony_id: opts.data.ceremony_id, response });
  return v.ok ? { ok: true } : v;
}
