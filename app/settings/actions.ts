"use server";

import { revalidatePath } from "next/cache";
import { requireProfileCapability } from "@/lib/auth/session";
import { normalizeEmail, validateEmail } from "@/lib/auth/validation";
import { getAuthErrorMessage } from "@/lib/auth/feedback";
import {
  isContactDeliveryMethod,
  type ContactDeliveryMethod,
} from "@/lib/contact-requests";
import { isOwnedProfileImagePath, PROVIDER_PROFILE_IMAGES_BUCKET } from "@/lib/providers/profile-image";
import { isProviderProfileId } from "@/lib/providers/slug";
import { getListingRevision, LISTING_CONFLICT_MESSAGE, runListingOperation } from "@/lib/providers/listing-save";
import { MAX_PROVIDER_SERVICE_REGIONS } from "@/lib/service-regions";
import { PROFILE_BIO_MAX_LENGTH } from "@/lib/settings/profile";
import { ACCOUNT_SETTINGS_CONFLICT_MESSAGE, getAccountSettingsRevision, saveAccountProfile } from "@/lib/settings/account-save";
import { getServerSupabaseClient } from "@/lib/supabase/server";

export type AccountSettingsFieldErrors = Partial<
  Record<
    "displayName" | "email" | "phone" | "bio" | "profileImagePath",
    string
  >
>;

export type AccountSettingsFormState = {
  status: "idle" | "success" | "error";
  message: string;
  fieldErrors: AccountSettingsFieldErrors;
  revision?: string;
  reloadRequired?: boolean;
};

export type ProviderServiceRegionsFormState = {
  status: "idle" | "success" | "error";
  message: string;
  fieldError: string;
  revision?: string;
  reloadRequired?: boolean;
};

export type ProviderCommunicationPreferencesFieldErrors = Partial<
  Record<"contactDeliveryMethod" | "notificationEmail", string>
>;

export type ProviderCommunicationPreferencesFormState = {
  status: "idle" | "success" | "error";
  message: string;
  fieldErrors: ProviderCommunicationPreferencesFieldErrors;
};

function getFormString(formData: FormData, key: string) {
  const value = formData.get(key);

  return typeof value === "string" ? value.trim() : "";
}

function getFormStrings(formData: FormData, key: string) {
  return formData
    .getAll(key)
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean);
}

function getFormBoolean(formData: FormData, key: string) {
  return formData.get(key) === "on";
}

function hasFieldErrors(errors: AccountSettingsFieldErrors) {
  return Object.values(errors).some(Boolean);
}

function hasProviderCommunicationPreferencesFieldErrors(
  errors: ProviderCommunicationPreferencesFieldErrors,
) {
  return Object.values(errors).some(Boolean);
}

export async function saveAccountSettings(
  _previousState: AccountSettingsFormState,
  formData: FormData,
): Promise<AccountSettingsFormState> {
  const profile = await requireProfileCapability("manage_account_settings");
  const revision = getAccountSettingsRevision(formData.get("expectedSettingsRevision"));
  if (!revision) {
    return { status: "error", message: ACCOUNT_SETTINGS_CONFLICT_MESSAGE, fieldErrors: {}, reloadRequired: true };
  }
  const values = {
    displayName: getFormString(formData, "displayName"),
    email: normalizeEmail(getFormString(formData, "email")),
    phone: getFormString(formData, "phone"),
    bio: getFormString(formData, "bio"),
    profileImagePath: getFormString(formData, "profileImagePath"),
  };
  const fieldErrors: AccountSettingsFieldErrors = {};

  if (!values.displayName) {
    fieldErrors.displayName = "Display name is required.";
  } else if (values.displayName.length > 120) {
    fieldErrors.displayName = "Display name must be 120 characters or fewer.";
  }

  const emailError = validateEmail(values.email);
  if (emailError) {
    fieldErrors.email = emailError;
  }

  if (values.phone.length > 40) {
    fieldErrors.phone = "Phone must be 40 characters or fewer.";
  }

  if (values.bio.length > PROFILE_BIO_MAX_LENGTH) {
    fieldErrors.bio = `Biography must be ${PROFILE_BIO_MAX_LENGTH} characters or fewer.`;
  }

  if (
    values.profileImagePath &&
    !isOwnedProfileImagePath(values.profileImagePath, profile.id)
  ) {
    fieldErrors.profileImagePath =
      "The uploaded image does not belong to this account.";
  }

  if (hasFieldErrors(fieldErrors)) {
    return {
      status: "error",
      message: "Please fix the highlighted fields.",
      fieldErrors,
      revision,
    };
  }

  const supabase = await getServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { status: "error", message: "Sign in again before saving your account details.", fieldErrors: {}, reloadRequired: true };
  }
  const emailChanged = normalizeEmail(user?.email ?? "") !== values.email;

  let profileImageUrl: string | null = null;

  if (values.profileImagePath) {
    const {
      data: { publicUrl },
    } = supabase.storage
      .from(PROVIDER_PROFILE_IMAGES_BUCKET)
      .getPublicUrl(values.profileImagePath);

    profileImageUrl = publicUrl;
  }

  const saved = await saveAccountProfile(supabase, revision, {
    full_name: values.displayName,
    phone: values.phone || null,
    bio: values.bio || null,
    avatar_path: values.profileImagePath || null,
    avatar_url: profileImageUrl,
  });

  if (saved.error !== null) {
    return {
      status: "error",
      message: saved.error,
      fieldErrors: {},
      reloadRequired: true,
    };
  }

  // Do not send an email-change request from an outdated or failed profile form.
  const emailUpdate = emailChanged ? await supabase.auth.updateUser({ email: values.email }) : null;

  const { data: providerProfile } = await supabase
    .from("provider_profiles")
    .select("slug")
    .eq("user_id", profile.id)
    .maybeSingle();

  revalidatePath("/settings");
  revalidatePath("/dashboard");
  revalidatePath("/provider/dashboard");
  revalidatePath("/search");

  if (providerProfile?.slug) {
    revalidatePath(`/providers/${providerProfile.slug}`);
  }

  if (emailUpdate?.error) {
    const guidance = getAuthErrorMessage({ code: emailUpdate.error.code, message: emailUpdate.error.message },
      "The email change could not be requested. Review your email address and try again.");
    return {
      status: "error",
      message: "Your account details were saved. " + guidance,
      revision: saved.revision,
      fieldErrors: { email: guidance },
    };
  }

  if (emailChanged && normalizeEmail(emailUpdate?.data.user?.email ?? "") === values.email) {
    // Auth may accept a change immediately under its configured rules. Its DB
    // trigger advances the profile version; never reuse the pre-change form.
    return {
      status: "success", revision: saved.revision, reloadRequired: true,
      message: "Settings saved. Your email address was updated. Reload Settings before making more changes.",
      fieldErrors: {},
    };
  }

  return {
    status: "success",
    revision: saved.revision,
    message: emailChanged
      ? "Settings saved. Check your email inboxes and follow the confirmation instructions to finish changing your email address. Your current address stays in use until the change is confirmed."
      : "Settings saved.",
    fieldErrors: {},
  };
}

export async function saveProviderServiceRegions(
  _previousState: ProviderServiceRegionsFormState,
  formData: FormData,
): Promise<ProviderServiceRegionsFormState> {
  const profile = await requireProfileCapability("manage_provider_profile");
  const revision = getListingRevision(formData.get("expectedRegionsRevision"));
  if (!revision || revision === "0") return { status: "error", message: LISTING_CONFLICT_MESSAGE, fieldError: "", reloadRequired: true };
  const result = await replaceProviderRegions(formData, revision, profile.id);
  return { revision, ...result };
}

async function replaceProviderRegions(formData: FormData, revision: string, accountId: string): Promise<ProviderServiceRegionsFormState> {
  const serviceRegionIds = getFormStrings(formData, "serviceRegionIds");
  const uniqueServiceRegionIds = Array.from(new Set(serviceRegionIds));

  if (uniqueServiceRegionIds.length !== serviceRegionIds.length) {
    return {
      status: "error",
      message: "Service regions could not be saved.",
      fieldError: "Choose unique service regions.",
    };
  }

  if (serviceRegionIds.length > MAX_PROVIDER_SERVICE_REGIONS) {
    return {
      status: "error",
      message: "Service regions could not be saved.",
      fieldError: `Choose no more than ${MAX_PROVIDER_SERVICE_REGIONS} service regions.`,
    };
  }

  if (serviceRegionIds.some((regionId) => !isProviderProfileId(regionId))) {
    return {
      status: "error",
      message: "Service regions could not be saved.",
      fieldError: "Choose valid service regions.",
    };
  }

  const supabase = await getServerSupabaseClient();
  const { data: providerProfile, error: providerProfileError } = await supabase
    .from("provider_profiles")
    .select("id,slug")
    .eq("user_id", accountId)
    .maybeSingle();

  if (providerProfileError || !providerProfile) {
    return {
      status: "error",
      message: "Create and save your provider listing before adding regions.",
      fieldError: "",
    };
  }

  if (serviceRegionIds.length > 0) {
    const { data: verifiedRegions, error: regionError } = await supabase
      .from("service_regions")
      .select("id")
      .in("id", serviceRegionIds)
      .eq("is_active", true);

    if (
      regionError ||
      (verifiedRegions ?? []).length !== serviceRegionIds.length
    ) {
      return {
        status: "error",
        message: "Service regions could not be saved.",
        fieldError: "Choose valid active service regions.",
      };
    }
  }

  const result = await runListingOperation(supabase, "save_provider_service_regions", {
    selected_service_region_ids: serviceRegionIds,
    expected_regions_revision: revision,
  });
  if (result.error !== null) return { status: "error", message: result.error, fieldError: "", reloadRequired: true };

  revalidatePath("/settings");
  revalidatePath("/provider/dashboard");
  revalidatePath("/search");
  revalidatePath("/providers/" + providerProfile.slug);
  revalidatePath("/admin/dashboard");
  revalidatePath("/admin/dashboard/providers/" + providerProfile.id);

  return {
    status: "success",
    revision: result.data.regions_revision,
    message: result.data.no_changes ? "Service regions are unchanged."
      : result.data.status === "inactive" ? "Service regions saved. Your listing remains inactive."
        : result.data.status === "active" ? "Service region edits saved as a draft. Your approved listing remains public. Submit your business listing for review when ready."
          : "Service regions saved as a draft. Submit your business listing for approval when ready to publish.",
    fieldError: "",
  };
}

export async function saveProviderCommunicationPreferences(
  _previousState: ProviderCommunicationPreferencesFormState,
  formData: FormData,
): Promise<ProviderCommunicationPreferencesFormState> {
  const profile = await requireProfileCapability("manage_provider_profile");
  const contactDeliveryMethodValue = getFormString(
    formData,
    "contactDeliveryMethod",
  );
  const contactDeliveryMethod: ContactDeliveryMethod | null =
    isContactDeliveryMethod(contactDeliveryMethodValue)
      ? contactDeliveryMethodValue
      : null;
  const values = {
    acceptNewInquiries: getFormBoolean(formData, "acceptNewInquiries"),
    contactDeliveryMethod,
    newMessageEmailEnabled: getFormBoolean(
      formData,
      "newMessageEmailEnabled",
    ),
    notificationEmail: normalizeEmail(
      getFormString(formData, "notificationEmail"),
    ),
  };
  const fieldErrors: ProviderCommunicationPreferencesFieldErrors = {};

  if (!values.contactDeliveryMethod) {
    fieldErrors.contactDeliveryMethod = "Choose a contact delivery method.";
  }

  if (
    values.notificationEmail ||
    (values.acceptNewInquiries && values.contactDeliveryMethod === "email") ||
    values.newMessageEmailEnabled
  ) {
    const notificationEmailError = validateEmail(values.notificationEmail);

    if (notificationEmailError) {
      fieldErrors.notificationEmail = notificationEmailError;
    }
  }

  if (hasProviderCommunicationPreferencesFieldErrors(fieldErrors)) {
    return {
      status: "error",
      message: "Please fix the highlighted fields.",
      fieldErrors,
    };
  }

  const supabase = await getServerSupabaseClient();
  const { data: providerProfile, error: providerProfileError } = await supabase
    .from("provider_profiles")
    .select("id,slug")
    .eq("user_id", profile.id)
    .maybeSingle();

  if (providerProfileError || !providerProfile) {
    return {
      status: "error",
      message:
        "Create and save your provider listing before changing inquiry preferences.",
      fieldErrors: {},
    };
  }

  const { error } = await supabase.rpc(
    "update_provider_communication_preferences",
    {
      target_accept_new_inquiries: values.acceptNewInquiries,
      target_contact_delivery_method:
        values.contactDeliveryMethod ?? "in_app",
      target_new_message_email_enabled: values.newMessageEmailEnabled,
      target_notification_email: values.notificationEmail || null,
      target_provider_profile_id: providerProfile.id,
    },
  );

  if (error) {
    return {
      status: "error",
      message:
        "Inquiry preferences could not be saved. Please review the fields and try again.",
      fieldErrors: {},
    };
  }

  revalidatePath("/settings");
  revalidatePath("/provider/dashboard");
  revalidatePath("/search");
  revalidatePath(`/providers/${providerProfile.slug}`);

  return {
    status: "success",
    message: values.acceptNewInquiries
      ? "Inquiry preferences saved."
      : "Inquiry preferences saved. New inquiries are currently disabled.",
    fieldErrors: {},
  };
}
