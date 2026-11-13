/**
 * SERVER-ONLY transport. nominara-api uses cookie-only `__Host-` sessions and has no CORS, so the
 * browser never calls it: every call runs on the app's server, forwarding the browser's cookies.
 *
 * NEXT_PUBLIC_NOMINARA_DATA=demo hands the SAME typed client an in-memory backend that implements
 * the documented endpoints; =api points it at a real nominara-api (lib/env.ts). Nothing else in
 * the app changes between the two.
 */
import { cookies, headers as requestHeaders } from "next/headers";
import { createNominaraClient, isErrorCode, type NominaraClient } from "@nominara/client";
import { demoFetch } from "@/lib/demo/backend";
import { parseWalletHeaders, type ApiResult, type Pagination, type Problem, type ResponseMeta } from "./contract";

import { DATA_SOURCE } from "@/lib/env";
import { NOT_AVAILABLE_REASON } from "./availability";
import { isSafeRawUrl } from "./safe-url";
import { DEMO_SOURCE_HEADER, isDemoServed } from "./demo-served";
import { FORWARDED_FOR_HEADER, relayableChain, relayableUserAgent, relayForwardedFor, USER_AGENT_HEADER } from "./forwarded-for";
import { REFRESH_COOKIE, mergeCookieHeader, refreshSession } from "@/lib/session/refresh";

export { DATA_SOURCE };
const BASE_URL = DATA_SOURCE === "api" ? (process.env.NOMINARA_API_URL ?? "http://localhost:4000") : "http://demo.nominara.internal";

/**
 * Where a request goes. In demo mode, to the in-memory backend. In api mode, to nominara-api, with ONE
 * exception: a route on the reviewed allow-list (lib/api/demo-served.ts) is answered by the demo
 * backend and its response is marked. This is a routing decision made BEFORE the request: nothing the
 * API answers (404, 5xx, a network failure) is ever replaced by demo data.
 */
export function upstream(req: Request): Promise<Response> {
  if (DATA_SOURCE === "demo") return demoFetch(req);
  if (isDemoServed(req.method, new URL(req.url).pathname)) return demoFetch(req, { hybrid: true });
  return fetch(req);
}

export function upstreamUrl(path: string): string {
  return `${BASE_URL}${path}`;
}

/** The X-Forwarded-For chain that arrived with the current request (STORY-148), or null. Outside a request scope: nothing arrived. */
export async function arrivedForwardedFor(): Promise<string | null> {
  try {
    return relayableChain((await requestHeaders()).get(FORWARDED_FOR_HEADER));
  } catch {
    return null;
  }
}

/** The browser's User-Agent that arrived with the current request (STORY-096 AC4), or null. */
export async function arrivedUserAgent(): Promise<string | null> {
  try {
    return relayableUserAgent((await requestHeaders()).get(USER_AGENT_HEADER));
  } catch {
    return null;
  }
}

export async function forwardedHeaders(): Promise<Record<string, string>> {
  const jar = await cookies();
  const headers: Record<string, string> = {};
  const chain = await arrivedForwardedFor();
  if (chain) headers[FORWARDED_FOR_HEADER] = chain;
  const agent = await arrivedUserAgent();
  if (agent) headers[USER_AGENT_HEADER] = agent;
  const cookie = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  if (cookie) headers.cookie = cookie;
  const csrf = jar.get("__Host-nominara-csrf")?.value;
  if (csrf) headers["x-nominara-csrf-token"] = csrf;
  return headers;
}

/**
 * A 401 the session can recover from by rotating: the access token expired, or a plan/entitlement change left its
 * `ent_v` behind (the closed taxonomy carries that as `unauthenticated` + `details.reason: "entitlement_stale"`).
 */
export function isRefreshableProblem(problem: { error?: { code?: string; details?: { reason?: string } | null } } | null): boolean {
  const e = problem?.error;
  return e?.code === "token_expired" || (e?.code === "unauthenticated" && e.details?.reason === "entitlement_stale");
}

/**
 * `upstream` plus one silent session refresh: a refreshable 401 (see `isRefreshableProblem`) triggers a single
 * (single-flight) /auth/refresh, the rotated cookies are written to the browser where the runtime
 * allows it, and the request is retried once with them. A second 401 is returned as-is.
 */
export async function upstreamWithRefresh(req: Request): Promise<Response> {
  const retry = req.clone();
  const res = await upstream(req);
  if (DATA_SOURCE !== "api" || res.status !== 401) return res;
  const problem = (await res.clone().json().catch(() => null)) as Parameters<typeof isRefreshableProblem>[0];
  if (!isRefreshableProblem(problem)) return res;
  const jar = await cookies();
  const refresh = jar.get(REFRESH_COOKIE)?.value;
  if (!refresh) return res;
  const result = await refreshSession(refresh, relayForwardedFor(upstream, await arrivedForwardedFor(), await arrivedUserAgent()), upstreamUrl("/v1/auth/refresh"));
  if (!result.ok) return res;
  for (const c of result.cookies) {
    try {
      jar.set(c.name, c.value, { httpOnly: c.httpOnly, secure: c.secure, sameSite: c.sameSite, path: c.path, maxAge: c.maxAge });
    } catch {
      // Server Components cannot write cookies; the proxy refreshes before render, so this is a backstop.
    }
  }
  const headers = new Headers(retry.headers);
  headers.set("cookie", mergeCookieHeader(headers.get("cookie") ?? "", result.cookies));
  const csrf = result.cookies.find((c) => c.name === "__Host-nominara-csrf")?.value;
  if (csrf) headers.set("x-nominara-csrf-token", csrf);
  return upstream(new Request(retry, { headers }));
}

/** `onResponse` sees each raw response (headers included) before it is settled: the one way a Set-Cookie the API puts on a reply can be relayed. */
export async function client(opts: { onResponse?: (res: Response) => Promise<void> } = {}): Promise<NominaraClient> {
  const { onResponse } = opts;
  const send = onResponse
    ? async (req: Request) => {
        const res = await upstreamWithRefresh(req);
        await onResponse(res);
        return res;
      }
    : upstreamWithRefresh;
  return createNominaraClient({ baseUrl: BASE_URL, fetch: send, headers: await forwardedHeaders() });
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
    const demo = response.headers.get(DEMO_SOURCE_HEADER) === "demo" ? ({ demo: true } as const) : {};
    if (error !== undefined || !response.ok) return { ok: false, status: response.status, error: toProblem(error, response.status), wallet, ...demo };
    // A 204 has no body: openapi-fetch hands back `data: undefined`, which is success with nothing to read.
    if (response.status === 204) return { ok: true, data: null as T, wallet, ...demo };
    const etag = response.headers.get("etag") ?? undefined;
    return { ok: true, data: (data as { data: T }).data, wallet, meta: (data as { meta?: ResponseMeta }).meta, pagination: (data as { pagination?: Pagination }).pagination, ...demo, ...(etag ? { etag } : {}) };
  } catch {
    return { ok: false, status: 503, error: { code: "degraded", message: "The service could not be reached.", request_id: "" }, wallet: null };
  }
}

/**
 * An endpoint that answers with a redirect (GET /v1/results/{id}/raw: 302 to a 60-second pre-signed URL). The call
 * must be made with `redirect: "manual"`; the `Location` is the result. Anything else is settled as usual, so a 403
 * or a 404 stays the API's problem. A 302 with no `Location` is a failure, never an empty URL.
 */
export async function settleRedirect(call: Promise<{ data?: unknown; error?: unknown; response: Response }>): Promise<ApiResult<{ url: string }>> {
  try {
    const result = await call;
    const { response } = result;
    if (response.status >= 300 && response.status < 400) {
      const url = response.headers.get("location");
      if (url && !isSafeRawUrl(url, DATA_SOURCE === "demo")) return { ok: false, status: 502, error: { code: "internal_error", message: "The redirect pointed somewhere unsafe.", request_id: "" }, wallet: parseWalletHeaders(response.headers) };
      if (url) return { ok: true, data: { url }, wallet: parseWalletHeaders(response.headers), ...(response.headers.get(DEMO_SOURCE_HEADER) === "demo" ? { demo: true as const } : {}) };
      return { ok: false, status: 502, error: { code: "internal_error", message: "The redirect had no destination.", request_id: "" }, wallet: parseWalletHeaders(response.headers) };
    }
    return settle<{ url: string }>(Promise.resolve(result));
  } catch {
    return { ok: false, status: 503, error: { code: "degraded", message: "The service could not be reached.", request_id: "" }, wallet: null };
  }
}

/** A documented endpoint not yet in @nominara/client (see pending.ts). Same transport, same envelope. */
export async function pending<T>(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown, extra?: Record<string, string>): Promise<ApiResult<T>> {
  try {
    const res = await upstreamWithRefresh(
      new Request(upstreamUrl(`/v1${path}`), {
        method,
        headers: { ...(await forwardedHeaders()), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...extra },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    const wallet = parseWalletHeaders(res.headers);
    const demo = res.headers.get(DEMO_SOURCE_HEADER) === "demo" ? ({ demo: true } as const) : {};
    const json = res.status === 204 ? null : await res.json().catch(() => null);
    if (!res.ok) return { ok: false, status: res.status, error: toProblem(json, res.status), wallet, ...demo };
    return { ok: true, data: (json === null ? null : (json as { data: T }).data) as T, wallet, ...demo };
  } catch {
    return { ok: false, status: 503, error: { code: "degraded", message: "The service could not be reached.", request_id: "" }, wallet: null };
  }
}

/** The answer for a route the API does not serve yet: no request is made. See lib/api/availability.ts. */
export function notAvailableYet<T>(what: string): ApiResult<T> {
  return { ok: false, status: 404, error: { code: "not_found", message: `${what} isn’t available yet.`, details: { reason: NOT_AVAILABLE_REASON }, request_id: "" }, wallet: null };
}
