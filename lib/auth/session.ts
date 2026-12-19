import { cache } from "react";
import { redirect } from "next/navigation";
import {
  getDashboardPathForRole,
  getProfileRoleForUser,
  hasProfileCapability,
  hasRequiredRole,
  type ProfileCapability,
  type ProfileRole,
} from "@/lib/auth/roles";
import { getServerSupabaseClient } from "@/lib/supabase/server";

export type CurrentProfile = {
  id: string;
  email: string | null;
  fullName: string | null;
  role: ProfileRole;
};

function getMetadataString(metadata: unknown, key: string) {
  if (!metadata || typeof metadata !== "object") {
    return null;
  }

  const value = (metadata as Record<string, unknown>)[key];

  return typeof value === "string" && value.trim() ? value : null;
}

export const getCurrentProfile = cache(async (): Promise<CurrentProfile | null> => {
  const supabase = await getServerSupabaseClient();
  const { data, error } = await supabase.auth.getClaims();

  if (error || !data?.claims?.sub) {
    return null;
  }

  const userId = data.claims.sub;
  const role = await getProfileRoleForUser(supabase, userId);

  if (!role) {
    return null;
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("email, full_name")
    .eq("id", userId)
    .maybeSingle();

  return {
    id: userId,
    email: profile?.email ?? data.claims.email ?? null,
    fullName:
      profile?.full_name ??
      getMetadataString(data.claims.user_metadata, "full_name"),
    role,
  };
});

// The database verifies the signed AAL claim against the current Auth session,
// enrolled factor and canonical profile. A failed or missing RPC grants nothing.
export const administratorAssurance = cache(async () => {
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") return "unavailable";
  const supabase = await getServerSupabaseClient();
  const { data, error } = await supabase.rpc("admin_session_verified");
  if (error || typeof data !== "boolean") return "unavailable";
  return data ? "verified" : "challenge";
});

export async function administratorVerified() {
  return (await administratorAssurance()) === "verified";
}

async function enforceAdminVerification(role: ProfileRole) {
  if (role === "admin" && !(await administratorVerified())) {
    redirect("/admin/verify");
  }
}

export async function requireProfileRole(requiredRole: ProfileRole) {
  const profile = await getCurrentProfile();

  if (!profile) {
    redirect("/login");
  }

  if (!hasRequiredRole(profile.role, requiredRole)) {
    redirect(getDashboardPathForRole(profile.role));
  }

  await enforceAdminVerification(profile.role);
  return profile;
}

export async function requireProfileCapability(
  requiredCapability: ProfileCapability,
) {
  const profile = await getCurrentProfile();

  if (!profile) {
    redirect("/login");
  }

  if (!hasProfileCapability(profile.role, requiredCapability)) {
    redirect(getDashboardPathForRole(profile.role));
  }

  if (requiredCapability === "administer_platform") await enforceAdminVerification(profile.role);
  return profile;
}
