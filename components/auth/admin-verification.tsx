"use client";

import { useState, type FormEvent } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";

type Props = { accountId: string; factorIds: string[] };
const button = "rounded-lg bg-emerald-700 px-5 py-3 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60";

export function AdminVerification({ accountId, factorIds }: Props) {
  const [factor, setFactor] = useState(factorIds[0] ?? "");
  const [qr, setQr] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    setCode("");
    try {
      const client = getSupabaseClient();
      const { data, error } = await client.auth.getUser();
      if (error || data.user?.id !== accountId) {
        setQr("");
        setMessage("Your session changed. Reload this page and sign in again.");
        return;
      }
      if (!factor) {
        if (data.user.factors?.some((item) => item.status === "verified")) {
          window.location.reload();
          return;
        }
        const enrollment = await client.auth.mfa.enroll({ factorType: "totp", issuer: "MyRealHub" });
        const image = enrollment.data?.totp.qr_code;
        if (enrollment.error || !image?.startsWith("data:image/svg+xml;utf-8,")) {
          setMessage("Could not start setup. Try again later or contact the account owner.");
          return;
        }
        setFactor(enrollment.data.id);
        setQr(image);
        return;
      }
      const verified = await client.auth.mfa.challengeAndVerify({ factorId: factor, code });
      if (verified.error || verified.data?.user?.id !== accountId) {
        setMessage("Could not verify that code. Wait for a fresh code, then try again.");
        return;
      }
      setQr("");
      // Require a new server request with the upgraded session cookies.
      window.location.replace("/admin/dashboard");
    } catch {
      setMessage("Verification is unavailable. Please try again later.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-6 space-y-5 rounded-2xl border border-stone-200 bg-white p-6">
      {!factor && (
        <p>Use an authenticator app to protect your administrator account. Have your phone ready before starting.</p>
      )}
      {qr && (
        <div className="space-y-3">
          <p>Scan this private QR code with your authenticator app. Never share or screenshot it.</p>
          {/* Keep the enrollment secret in this browser. Never send it to an image optimizer. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} width="220" height="220" alt="Private authenticator setup QR code" className="mx-auto" />
        </div>
      )}
      {factorIds.length > 1 && (
        <label className="block font-medium">Authenticator
          <select className="mt-2 block w-full rounded-lg border p-3" value={factor} disabled={busy}
            onChange={(event) => { setFactor(event.target.value); setCode(""); }}>
            {factorIds.map((id, i) => <option key={id} value={id}>Authenticator {i + 1}</option>)}
          </select>
        </label>
      )}
      {factor && (
        <label className="block font-medium">Six-digit code from your authenticator app
          <input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
            className="mt-2 block w-full rounded-lg border border-stone-400 p-3 text-xl tracking-widest"
            value={code} disabled={busy} onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, ""))} />
        </label>
      )}
      {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
      <button type="submit" className={button} disabled={busy || (!!factor && code.length !== 6)}>
        {busy ? "Please wait…" : factor ? "Verify and continue" : "Set up authenticator"}
      </button>
      <p className="text-sm text-stone-600">Lost access? Contact the account owner for recovery. Never send a verification code by email.</p>
    </form>
  );
}
