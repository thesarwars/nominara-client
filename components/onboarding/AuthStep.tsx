"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { listWorkspaces } from "@/lib/api/session";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { authPost, DEMO, passkeyCeremony } from "./authClient";
import { Field, FormError, inputCls, OnboardingFrame } from "./Frame";

type Mode = "sign_in" | "sign_up";
const PROVIDERS = [
  { key: "google", label: "Google" },
  { key: "github", label: "GitHub" },
  { key: "microsoft", label: "Microsoft" },
] as const;

/** After any successful sign-in: no workspace yet → step 2, otherwise where they were going. */
export async function routeAfterAuth(router: ReturnType<typeof useRouter>, next: string | null) {
  const ws = await listWorkspaces();
  if (ws.ok && ws.data.length === 0) router.push("/onboarding/persona");
  else router.push(next && next.startsWith("/") ? next : "/");
  router.refresh();
}

/**
 * Step 1 — Auth (page-inventory §2): passkey as the primary call to action, an OAuth row, email
 * OTP as the fallback, enterprise SSO by workspace slug. A new user reaches step 2 in two
 * interactions via OAuth (provider button → consent).
 */
export function AuthStep() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next");
  const [mode, setMode] = useState<Mode>(params.get("mode") === "sign_up" ? "sign_up" : "sign_in");
  // Passkey-capable browsers show passkey first (page-inventory §2).
  const [passkeyFirst] = useState(() => typeof window === "undefined" || "PublicKeyCredential" in window);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [sso, setSso] = useState("");
  const [showSso, setShowSso] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<{ ok: boolean; error?: { message: string } }>) => {
    setBusy(key);
    setError(null);
    const r = await fn();
    setBusy(null);
    if (!r.ok) setError(r.error?.message ?? "Something went wrong.");
    return r.ok;
  };

  const passkey = () =>
    run("passkey", async () => {
      if (mode === "sign_up" && !email) return { ok: false, error: { message: "Enter your work email to create a passkey." } };
      const r = await passkeyCeremony(mode === "sign_up" ? "registration" : "assertion", email);
      if (r.ok) await routeAfterAuth(router, next);
      return r;
    });

  const oauth = (provider: string) =>
    run(provider, async () => {
      const r = await authPost<{ authorization_url: string }>(`oauth/${provider}/start${DEMO ? `?intent=${mode}` : ""}`);
      if (r.ok) window.location.assign(r.data.authorization_url);
      return r;
    });

  const requestOtp = () =>
    run("otp", async () => {
      const r = await authPost("otp/request", { email });
      if (r.ok) setOtpSent(true);
      return r;
    });

  const verifyOtp = () =>
    run("verify", async () => {
      const r = await authPost("otp/verify", { email, code });
      if (r.ok) await routeAfterAuth(router, next);
      return r;
    });

  const startSso = () =>
    run("sso", async () => {
      const r = await authPost<{ authorization_url: string }>(`sso/${encodeURIComponent(sso)}/start`);
      if (r.ok) window.location.assign(r.data.authorization_url);
      return r;
    });

  const passkeyBlock = (
    <div className="space-y-3">
      {mode === "sign_up" && (
        <Field label="Work email" htmlFor="pk-email">
          <input id="pk-email" type="email" autoComplete="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
        </Field>
      )}
      <Button variant="primary" className="w-full" onClick={passkey} disabled={busy !== null}>
        <Icon name="key" size={16} />
        {mode === "sign_in" ? "Sign in with a passkey" : "Create an account with a passkey"}
      </Button>
    </div>
  );

  const otpBlock = (
    <div className="space-y-3">
      {!otpSent ? (
        <>
          <Field label="Email" htmlFor="otp-email">
            <input id="otp-email" type="email" autoComplete="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
          </Field>
          <Button className="w-full" onClick={requestOtp} disabled={!email || busy !== null}>
            <Icon name="mail" size={15} /> Email me a sign-in code
          </Button>
        </>
      ) : (
        <>
          <Field label={`Enter the 8-digit code sent to ${email}`} htmlFor="otp-code" hint={DEMO ? "Demo mode: any 8 digits work." : "The code expires in 10 minutes."}>
            <input
              id="otp-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={8}
              className={cx(inputCls, "tnum tracking-[0.3em]")}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </Field>
          <div className="flex gap-2">
            <Button className="flex-1" variant="primary" onClick={verifyOtp} disabled={code.length !== 8 || busy !== null}>
              Continue
            </Button>
            <Button onClick={() => (setOtpSent(false), setCode(""))}>Change email</Button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <OnboardingFrame
      step={0}
      title={mode === "sign_in" ? "Sign in to Nominara" : "Create your account"}
      subtitle={mode === "sign_in" ? "Track how AI answer engines talk about your brand." : "Start with a URL. We’ll handle discovery and your first prompts."}
    >
      <div className="rounded-lg border border-line bg-surface p-5">
        <div role="tablist" aria-label="Account" className="mb-5 grid grid-cols-2 rounded-md bg-surface-2 p-1 text-[13px] font-medium">
          {(["sign_in", "sign_up"] as const).map((m) => (
            <button key={m} role="tab" aria-selected={mode === m} onClick={() => (setMode(m), setError(null))} className={cx("h-8 rounded", mode === m ? "bg-surface text-fg shadow-sm" : "text-muted")}>
              {m === "sign_in" ? "Sign in" : "Sign up"}
            </button>
          ))}
        </div>

        {passkeyFirst ? passkeyBlock : otpBlock}

        <div className="my-5 flex items-center gap-3 text-[12px] text-subtle">
          <span className="h-px flex-1 bg-line" /> or continue with <span className="h-px flex-1 bg-line" />
        </div>
        <div className="grid grid-cols-3 gap-2">
          {PROVIDERS.map((p) => (
            <Button key={p.key} size="sm" onClick={() => oauth(p.key)} disabled={busy !== null}>
              {p.label}
            </Button>
          ))}
        </div>

        <div className="my-5 h-px bg-line" />
        {passkeyFirst ? otpBlock : passkeyBlock}

        <div className="mt-5">
          {!showSso ? (
            <button type="button" onClick={() => setShowSso(true)} className="text-[13px] font-medium text-primary-ink hover:underline">
              Use enterprise SSO
            </button>
          ) : (
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Field label="Workspace slug" htmlFor="sso-slug">
                  <input id="sso-slug" className={inputCls} value={sso} onChange={(e) => setSso(e.target.value)} placeholder="acme" />
                </Field>
              </div>
              <Button onClick={startSso} disabled={!sso || busy !== null}>
                Continue
              </Button>
            </div>
          )}
        </div>
        <div className="mt-4">
          <FormError>{error}</FormError>
        </div>
      </div>
      {DEMO && (
        <p className="mt-4 text-center text-[12px] text-muted">
          Demo mode — sign in with a passkey, or with <span className="font-medium text-fg-2">demo@nominara.test</span>, to open the seeded Apex Marketing workspace. Sign up to walk through onboarding.
        </p>
      )}
    </OnboardingFrame>
  );
}

/** OAuth return leg: hands the provider's code and state to the API through the proxy. */
export function OauthCallback() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const provider = params.get("provider") ?? "google";
    const qs = new URLSearchParams();
    for (const k of ["state", "code", "error", "error_description"]) {
      const v = params.get(k);
      if (v) qs.set(k, v);
    }
    fetch(`/api/auth/oauth/${provider}/callback?${qs}`)
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? "Sign-in was not completed.");
        await routeAfterAuth(router, null);
      })
      .catch((e: Error) => setError(e.message));
  }, [params, router]);
  return (
    <OnboardingFrame step={0} title="Signing you in…">
      {error ? (
        <div className="space-y-3">
          <FormError>{error}</FormError>
          <Button onClick={() => router.push("/onboarding/auth")}>Back to sign in</Button>
        </div>
      ) : (
        <p className="text-sm text-muted">One moment.</p>
      )}
    </OnboardingFrame>
  );
}
