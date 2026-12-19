import { redirect } from "next/navigation";
import { AdminVerification } from "@/components/auth/admin-verification";
import { administratorAssurance, getCurrentProfile } from "@/lib/auth/session";
import { getDashboardPathForRole } from "@/lib/auth/roles";
import { getServerSupabaseClient } from "@/lib/supabase/server";

export const metadata = { title: "Verify administrator access", robots: { index: false, follow: false } };

export default async function VerifyAdministratorPage() {
  // This is the only admin screen available before completing MFA.
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "admin") redirect(getDashboardPathForRole(profile.role));

  const assurance = await administratorAssurance();
  if (assurance === "verified") redirect("/admin/dashboard");
  const client = await getServerSupabaseClient();
  const { data, error } = await client.auth.mfa.listFactors();
  const unavailable = assurance === "unavailable" || error || !data ||
    (data.totp.length === 0 && data.all.some((factor) => factor.status === "verified"));

  return (
    <section className="mx-auto max-w-lg px-6 py-14">
      <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">Administrator security</p>
      <h1 className="mt-3 text-3xl font-semibold text-stone-950">Verify your identity</h1>
      {unavailable ? (
        <p role="alert" className="mt-5 text-stone-700">
          Verification is unavailable. Sign out and try again. If this continues, contact the account owner.
        </p>
      ) : (
        <AdminVerification accountId={profile.id} factorIds={data.totp.map(({ id }) => id)} />
      )}
    </section>
  );
}
