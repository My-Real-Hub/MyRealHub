import type { SupabaseClient } from "@supabase/supabase-js";
import { getListingRevision } from "../providers/listing-save";

export const ACCOUNT_SETTINGS_CONFLICT_MESSAGE =
  "Your account details changed after you opened this form. Copy any edits you want to keep, then reload and review the latest details before saving again.";

export function getAccountSettingsRevision(value: unknown): string | null {
  const revision = getListingRevision(value);
  return revision && revision !== "0" ? revision : null;
}

export async function saveAccountProfile(
  supabase: Pick<SupabaseClient, "rpc">,
  revision: string,
  fields: Record<string, string | null>,
): Promise<{ revision: string; error: null } | { revision: null; error: string }> {
  try {
    const { data, error } = await supabase.rpc("save_account_profile", {
      expected_revision: revision,
      profile_fields: fields,
    });
    if (error?.code === "PT409") return { revision: null, error: ACCOUNT_SETTINGS_CONFLICT_MESSAGE };
    const savedRevision = getAccountSettingsRevision(data?.settings_revision);
    if (error || !savedRevision) throw new Error("Unconfirmed account save");
    return { revision: savedRevision, error: null };
  } catch {
    return {
      revision: null,
      error: "The save could not be confirmed. Copy any edits you want to keep, then reload your account details before trying again.",
    };
  }
}
