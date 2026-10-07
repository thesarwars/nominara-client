/**
 * SERVER-ONLY transport. nominara-api uses cookie-only `__Host-` sessions and has no CORS, so the
 * browser never calls it: every call runs on the app's server, forwarding the browser's cookies.
 *
 * NEXT_PUBLIC_NOMINARA_DATA=demo hands the SAME typed client an in-memory backend that implements
 * the documented endpoints; =api points it at a real nominara-api (lib/env.ts). Nothing else in
 * the app changes between the two.
 */
import { cookies } from "next/headers";
import { createNominaraClient, isErrorCode, type NominaraClient } from "@nominara/client";
import { demoFetch } from "@/lib/demo/backend";
import { parseWalletHeaders, type ApiResult, type Problem, type ResponseMeta } from "./contract";

import { DATA_SOURCE } from "@/lib/env";

export { DATA_SOURCE };
const BASE_URL = DATA_SOURCE === "api" ? (process.env.NOMINARA_API_URL ?? "http://localhost:4000") : "http://demo.nominara.internal";

export function upstream(req: Request): Promise<Response> {
  return DATA_SOURCE === "demo" ? demoFetch(req) : fetch(req);
}

export function upstreamUrl(path: string): string {
  return `${BASE_URL}${path}`;
}

export async function forwardedHeaders(): Promise<Record<string, string>> {
  const jar = await cookies();
  const headers: Record<string, string> = {};
  const cookie = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  if (cookie) headers.cookie = cookie;
  const csrf = jar.get("__Host-nominara-csrf")?.value;
  if (csrf) headers["x-nominara-csrf-token"] = csrf;
  return headers;
}

export async function client(): Promise<NominaraClient> {
  return createNominaraClient({ baseUrl: BASE_URL, fetch: upstream, headers: await forwardedHeaders() });
}

/**
 * Path and query parameters. The generated client currently omits `{id}` path parameters and the
 * scorecards/growth-map query parameters from its types (reported to the API team), so they are
 * passed untyped here; request and response BODIES stay fully typed.
 */
export function params(path: Record<string, string>, query?: Record<string, string | undefined>) {
  const q = query ? Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined && v !== "")) : undefined;
  return { params: { path, query: q } as never };
}

export function idempotencyKey(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function toProblem(body: unknown, status: number): Problem {
  const err = (body as { error?: Partial<Problem> } | undefined)?.error;
  if (err && isErrorCode(err.code)) return err as Problem;
  return { code: "internal_error", message: `Request failed (${status}).`, request_id: "" };
}

/** Normalises an openapi-fetch result into ApiResult — expected errors are data, not throws. */
export async function settle<T>(call: Promise<{ data?: { data: T } | unknown; error?: unknown; response: Response }>): Promise<ApiResult<T>> {
  try {
    const { data, error, response } = await call;
    const wallet = parseWalletHeaders(response.headers);
    if (error !== undefined || !response.ok) return { ok: false, status: response.status, error: toProblem(error, response.status), wallet };
    return { ok: true, data: (data as { data: T }).data, wallet, meta: (data as { meta?: ResponseMeta }).meta };
  } catch {
    return { ok: false, status: 503, error: { code: "degraded", message: "The service could not be reached.", request_id: "" }, wallet: null };
  }
}

/** A documented endpoint not yet in @nominara/client (see pending.ts). Same transport, same envelope. */
export async function pending<T>(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown, extra?: Record<string, string>): Promise<ApiResult<T>> {
  try {
    const res = await upstream(
      new Request(upstreamUrl(`/v1${path}`), {
        method,
        headers: { ...(await forwardedHeaders()), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...extra },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    const wallet = parseWalletHeaders(res.headers);
    const json = res.status === 204 ? null : await res.json().catch(() => null);
    if (!res.ok) return { ok: false, status: res.status, error: toProblem(json, res.status), wallet };
    return { ok: true, data: (json === null ? null : (json as { data: T }).data) as T, wallet };
  } catch {
    return { ok: false, status: 503, error: { code: "degraded", message: "The service could not be reached.", request_id: "" }, wallet: null };
  }
}
