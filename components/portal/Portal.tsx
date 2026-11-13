"use client";

import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { ApiError, unwrap } from "@/lib/api/errors";
import { getPortalGrowthMap, getPortalMatrix, getPortalOverview, getPortalSources, getPortalTasks } from "@/lib/api/portal";
import { Button } from "@/components/ui/Button";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { PortalReport } from "./PortalReport";
import { PortalReadsContext, type PortalReads } from "./portal-reads";

/** The share token's own reads (GET only; the token's row bounds every one server-side). */
const SHARE_READS: PortalReads = {
  scope: "portal",
  growthMap: (...a) => getPortalGrowthMap(...a),
  matrix: (...a) => getPortalMatrix(...a),
  sources: (...a) => getPortalSources(...a),
  tasks: (...a) => getPortalTasks(...a),
};

/**
 * The client portal (page-inventory §16). Nothing renders before the password gate: the page HTML
 * carries no data, and every read after it is scoped by the token's own row (FR-POR-01/04).
 */
export function Portal({ secret }: { secret: string }) {
  const [state, setState] = useState<"gate" | "code" | "open" | "gone">("gate");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [needEmail, setNeedEmail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const gone = useCallback(() => setState("gone"), []);
  // One path for both steps. The request step (POST /portal/session) answers 200 with the cookie, or 202 `{code_sent}` for a link with allowed
  // email domains; the code step (the same path with `code`, which the route forwards to POST /portal/session/verify) answers 200 with the cookie. The refusals are the API's (api-specification §2).
  const send = async (url: string, payload: Record<string, string>, onOk: (status: number) => void) => {
    setBusy(true);
    setError(null);
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    setBusy(false);
    if (res.ok) return onOk(res.status);
    const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string; details?: { issues?: { path?: (string | number)[] }[]; retry_after_ms?: number } } } | null;
    const e = body?.error;
    // A revoked or expired link is 401 token_revoked and gets the neutral page; a wrong password, an unknown link and a refused domain are one message.
    if (e?.code === "token_revoked") return setState("gone");
    if (e?.code === "validation_failed" && e.details?.issues?.some((i) => i.path?.[0] === "email")) {
      setNeedEmail(true);
      return setError("Enter the work email this link was shared with.");
    }
    if (e?.code === "rate_limited") {
      const wait = waitText(e.details?.retry_after_ms ?? 0);
      // Keyed on the API's wording ("too many codes requested; try again later", portal-session.service.ts); tests/story-098 pins that exact message.
      return setError("code" in payload ? `Too many attempts. Try again in ${wait}.` : /codes/i.test(e.message ?? "") ? `Too many codes have been requested for this link. Try again in ${wait}.` : `Too many attempts. Try again in ${wait}.`);
    }
    if (res.status >= 500) return setError("The report is temporarily unavailable. Try again in a moment.");
    setError(e?.message ?? "Something went wrong. Try again.");
  };
  const submit = () =>
    send("/api/auth/portal-session", { secret, password, ...(email ? { email } : {}) }, (status) => {
      if (status === 202) {
        setCode("");
        return setState("code");
      }
      setState("open");
    });
  const verify = () => send("/api/auth/portal-session", { secret, ...(password ? { password } : {}), email, code: code.trim() }, () => setState("open"));

  if (state === "gone")
    return (
      <div className="grid min-h-screen place-items-center bg-canvas px-6">
        <p className="text-title text-fg-2">This link has expired.</p>
      </div>
    );
  if (state === "code")
    return (
      <div className="grid min-h-screen place-items-center bg-canvas px-6">
        <form
          className="w-full max-w-sm space-y-3 rounded-lg border border-line bg-surface p-6"
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <h1 className="text-heading font-semibold text-fg">Check your email</h1>
          <p className="text-ui text-muted">
            If <span className="font-medium text-fg-2">{email}</span> is allowed to view this report, we have sent it a 6-digit code. It is valid for 10 minutes.
          </p>
          <label className="block text-ui">
            <span className="mb-1 block text-fg-2">Code</span>
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required className="h-9 w-full rounded-md border border-line-input px-3 tnum tracking-widest focus:border-primary focus:outline-none" />
          </label>
          {error && (
            <p role="alert" className="text-ui text-critical">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" className="w-full" disabled={busy || code.trim().length < 6}>
            Verify code
          </Button>
          <button
            type="button"
            className="text-ui text-muted underline"
            onClick={() => {
              setError(null);
              setState("gate");
            }}
          >
            Use a different address
          </button>
        </form>
      </div>
    );
  if (state === "gate")
    return (
      <div className="grid min-h-screen place-items-center bg-canvas px-6">
        <form
          className="w-full max-w-sm space-y-3 rounded-lg border border-line bg-surface p-6"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <h1 className="text-heading font-semibold text-fg">A report has been shared with you</h1>
          <p className="text-ui text-muted">Enter the password you were given.</p>
          {needEmail && (
            <label className="block text-ui">
              <span className="mb-1 block text-fg-2">Work email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" className="h-9 w-full rounded-md border border-line-input px-3 focus:border-primary focus:outline-none" />
            </label>
          )}
          <label className="block text-ui">
            <span className="mb-1 block text-fg-2">Password</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className="h-9 w-full rounded-md border border-line-input px-3 focus:border-primary focus:outline-none" />
          </label>
          {error && (
            <p role="alert" className="text-ui text-critical">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" className="w-full" disabled={busy}>
            View report
          </Button>
        </form>
      </div>
    );
  return <PortalView onGone={gone} onGate={() => setState("gate")} />;
}

/** "15 minutes", "5 hours": the wait a rate-limit answer carries, in plain words (a daily cap runs to hours). */
function waitText(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  const hours = Math.ceil(minutes / 60);
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

function PortalView({ onGone, onGate }: { onGone: () => void; onGate: () => void }) {
  const [tf, setTf] = useState<string | undefined>(undefined);
  const ov = useQuery({ queryKey: ["portal", "overview", tf], queryFn: async () => unwrap(await getPortalOverview(tf)), retry: false });
  // Revoked while open: the neutral page. An expired portal session: back to the gate. Anything else
  // (an outage) is an error with Retry — it is not evidence the link is dead.
  const code = ov.error instanceof ApiError ? ov.error.problem.code : null;
  useEffect(() => {
    if (code === "token_revoked") onGone();
    else if (code === "unauthenticated") onGate();
  }, [code, onGone, onGate]);
  if (ov.isError) return code === "token_revoked" || code === "unauthenticated" ? null : <ErrorState message="The report couldn't be loaded. It may be a short outage." onRetry={() => void ov.refetch()} />;
  if (!ov.data)
    return (
      <div role="status" aria-busy="true" aria-label="Loading the report" className="m-6">
        <Skeleton className="h-96" />
      </div>
    );
  return (
    <PortalReadsContext.Provider value={SHARE_READS}>
      <PortalReport overview={ov.data} timeframe={tf} onTimeframe={setTf} onGone={onGone} onGate={onGate} />
    </PortalReadsContext.Provider>
  );
}
