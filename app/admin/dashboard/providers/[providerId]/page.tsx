import { getListingEditorSnapshot } from "@/lib/providers/listing-query";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  approveProviderProfile,
  rejectProviderProfile,
  setProviderActive,
  setProviderInactive,
  setProviderRatingModerationStatus,
} from "@/app/admin/dashboard/actions";
import {
  DashboardHeader,
  DashboardShell,
  DashboardStatCard,
} from "@/components/dashboard/dashboard-shell";
import { ProfileImage } from "@/components/providers/provider-profile-image";
import { ProviderReviewMessage } from "@/components/providers/provider-review-message";
import { requireProfileRole } from "@/lib/auth/session";
import type { ProviderProfileStatus, ProviderListingReviewStatus } from "@/lib/providers/profile-form";
import { getServerSupabaseClient } from "@/lib/supabase/server";

type AdminProviderReviewPageProps = {
  params: Promise<{ providerId: string }>;
  searchParams: Promise<{ review?: string | string[] }>;
};

type ProviderDetailRow = {
  id: string;
  revision: string;
  category_id: string | null;
  business_name: string | null;
  display_name: string | null;
  bio: string | null;
  phone: string | null;
  email: string | null;
  website_url: string | null;
  city: string | null;
  province_state: string | null;
  country: string | null;
  service_area: string | null;
  years_experience: number | null;
  license_number: string | null;
  profile_image_url: string | null;
  status: ProviderProfileStatus;
  review_status: ProviderListingReviewStatus | null;
  rejection_reason: string | null;
  submitted_at: string | null;
  approved_at: string | null;
  updated_at: string | null;
  created_at: string | null;
};

type ProviderReviewProfile = ProviderDetailRow & {
  categoryName: string | null;
  languageNames: string[];
  specialtyNames: string[];
  serviceRegionNames: string[];
};

type ProviderRatingModerationStatus = "visible" | "hidden" | "removed";

type AdminProviderRatingRow = {
  id: string;
  provider_profile_id: string;
  rater_user_id: string;
  reviewer_name: string | null;
  reviewer_email: string | null;
  rating: number;
  review: string | null;
  moderation_status: ProviderRatingModerationStatus;
  moderated_at: string | null;
  moderated_by: string | null;
  created_at: string;
  updated_at: string;
};

const statusLabels: Record<ProviderProfileStatus, string> = {
  draft: "Draft",
  pending_approval: "Pending approval",
  active: "Active",
  inactive: "Inactive",
  rejected: "Rejected",
};

const statusClassNames: Record<ProviderProfileStatus, string> = {
  draft: "border-amber-200 bg-amber-50 text-amber-900",
  pending_approval: "border-sky-200 bg-sky-50 text-sky-900",
  active: "border-emerald-200 bg-emerald-50 text-emerald-900",
  inactive: "border-stone-200 bg-stone-100 text-stone-700",
  rejected: "border-red-200 bg-red-50 text-red-800",
};

const ratingStatusLabels: Record<ProviderRatingModerationStatus, string> = {
  visible: "Visible",
  hidden: "Hidden",
  removed: "Removed",
};

const ratingStatusClassNames: Record<ProviderRatingModerationStatus, string> = {
  visible: "border-emerald-200 bg-emerald-50 text-emerald-900",
  hidden: "border-amber-200 bg-amber-50 text-amber-900",
  removed: "border-stone-200 bg-stone-100 text-stone-700",
};

const reviewMessages: Record<
  string,
  { tone: "success" | "error"; message: string }
> = {
  "edit-approved": {
    tone: "success", message: "Edits approved. The listing's current visibility is shown below.",
  },
  "edit-rejected": {
    tone: "success", message: "Edits returned for changes. The previously approved content is retained.",
  },
  approved: {
    tone: "success",
    message: "Listing approved. It is now active and public.",
  },
  rejected: {
    tone: "success",
    message: "Listing rejected. It is not visible publicly.",
  },
  inactive: {
    tone: "success",
    message:
      "Listing set inactive. It is hidden from the public directory.",
  },
  active: {
    tone: "success",
    message: "Listing set active. It is visible publicly again.",
  },
  "rating-hidden": {
    tone: "success",
    message:
      "Rating hidden. It is excluded from public reviews and aggregate ratings.",
  },
  "rating-removed": {
    tone: "success",
    message:
      "Rating marked removed. It is excluded from public reviews and aggregate ratings.",
  },
  "rating-visible": {
    tone: "success",
    message:
      "Rating made visible. It now contributes to public reviews and aggregate ratings.",
  },
  "missing-rejection-reason": {
    tone: "error",
    message: "Add a rejection reason of 1 to 1,000 characters before rejecting this profile.",
  },
  conflict: {
    tone: "error",
    message: "This listing changed after you opened the review. No status change was made. Review the latest details below before deciding again.",
  },
  "not-updated": {
    tone: "error",
    message:
      "The provider status could not be updated. Refresh and check the current status.",
  },
};

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

const adminProviderReviewNavItems = [
  { href: "/admin/dashboard#overview", label: "Overview", active: false },
  { href: "#profile", label: "Profile details", active: true },
  { href: "#review", label: "Status controls" },
  { href: "#ratings", label: "Ratings" },
  { href: "/admin/dashboard#providers", label: "Provider queue" },
];

function formatDate(value: string | null) {
  if (!value) {
    return "Not recorded";
  }

  return dateFormatter.format(new Date(value));
}

function getProviderName(provider: ProviderReviewProfile) {
  return (
    provider.business_name ??
    provider.display_name ??
    provider.email ??
    "Unnamed provider"
  );
}

function getLocation(provider: ProviderReviewProfile) {
  const parts = [provider.city].filter(Boolean);

  return parts.length > 0 ? parts.join(", ") : "Location not added";
}

function getReviewMessage(value: string | string[] | undefined) {
  const review = Array.isArray(value) ? value[0] : value;

  return review && Object.hasOwn(reviewMessages, review) ? reviewMessages[review] : null;
}

function getDisplayValue(value: string | number | null) {
  return value === null || value === "" ? "Not added" : String(value);
}

async function getProviderReviewProfile(providerId: string) {
  const supabase = await getServerSupabaseClient();
  return getListingEditorSnapshot(supabase, "id", providerId);
}

async function getProviderRatings(providerId: string) {
  const supabase = await getServerSupabaseClient();
  const { data, error } = await supabase.rpc("get_admin_provider_ratings", {
    target_provider_profile_id: providerId,
  });

  if (error) {
    return [] as AdminProviderRatingRow[];
  }

  return (data ?? []) as AdminProviderRatingRow[];
}

function StatusBadge({ status }: { status: ProviderProfileStatus }) {
  return (
    <span
      className={`inline-flex w-fit rounded-xl border px-3 py-1 text-sm font-semibold ${statusClassNames[status]}`}
    >
      {statusLabels[status]}
    </span>
  );
}

function RatingStatusBadge({
  status,
}: {
  status: ProviderRatingModerationStatus;
}) {
  return (
    <span
      className={`inline-flex w-fit rounded-xl border px-2.5 py-1 text-xs font-semibold ${ratingStatusClassNames[status]}`}
    >
      {ratingStatusLabels[status]}
    </span>
  );
}

function DetailItem({
  label,
  value,
}: {
  label: string;
  value: string | number | null;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold uppercase tracking-wide text-stone-500">
        {label}
      </dt>
      <dd className="mt-1 break-words text-sm font-medium text-stone-900">
        {getDisplayValue(value)}
      </dd>
    </div>
  );
}

function TagList({ items }: { items: string[] }) {
  if (items.length === 0) {
    return <p className="text-sm text-stone-500">None selected.</p>;
  }

  return (
    <div className="flex flex-wrap gap-2">
      {items.map((item) => (
        <span
          key={item}
          className="rounded-xl bg-stone-100 px-2.5 py-1.5 text-sm font-medium text-stone-800"
        >
          {item}
        </span>
      ))}
    </div>
  );
}

function StarRating({ rating }: { rating: number }) {
  return (
    <span
      className="inline-flex items-center gap-0.5 text-base"
      aria-label={`${rating} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((value) => (
        <span
          key={value}
          aria-hidden="true"
          className={value <= rating ? "text-amber-400" : "text-stone-300"}
        >
          ★
        </span>
      ))}
    </span>
  );
}

function ReviewActions({ provider }: { provider: ProviderReviewProfile }) {
  return (
    <article
      id="review"
      className="admin-dashboard-section rounded-2xl border border-stone-200 bg-white p-5 sm:p-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
            Review
          </p>
          <h2 className="mt-2 text-xl font-semibold text-stone-950">
            Status controls
          </h2>
        </div>
        <StatusBadge status={provider.status} />
      </div>
      <p className="mt-4 text-sm leading-6 text-stone-600">Approval reviews listing information for publication. It does not independently verify identity, licences, qualifications or insurance. Review any open content concerns before publishing. Example listings must remain unpublished.</p>

      {provider.status === "pending_approval" || provider.review_status === "pending_edit" ? (
        <div className="mt-6 grid gap-4">
          <form action={approveProviderProfile}>
            <input name="providerId" type="hidden" value={provider.id} />
            <input name="expectedRevision" type="hidden" value={provider.revision} />
            <button
              type="submit"
              className="h-11 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-4 focus:ring-emerald-100"
            >
              {provider.review_status === "pending_edit" ? "Approve edit" : "Approve listing"}
            </button>
          </form>

          <form
            action={rejectProviderProfile}
            className="grid gap-3 rounded-xl border border-red-100 bg-red-50 p-4"
          >
            <input name="providerId" type="hidden" value={provider.id} />
            <input name="expectedRevision" type="hidden" value={provider.revision} />
            <label
              htmlFor="rejection-reason"
              className="grid gap-2 text-sm font-medium text-red-900"
            >
              Rejection reason
              <textarea
                id="rejection-reason"
                name="rejectionReason"
                maxLength={1000}
                defaultValue={provider.rejection_reason ?? ""}
                className="min-h-28 rounded-xl border border-red-200 bg-white min-w-0 w-full px-3 py-3 text-base leading-6 sm:text-sm text-stone-950 outline-none transition focus:border-red-500 focus:ring-4 focus:ring-red-100"
                required
              />
            </label>
            <button
              type="submit"
              className="h-11 w-fit rounded-xl bg-red-700 px-4 text-sm font-semibold text-white transition hover:bg-red-800 focus:outline-none focus:ring-4 focus:ring-red-100"
            >
              {provider.review_status === "pending_edit" ? "Reject edit" : "Reject listing"}
            </button>
          </form>
        </div>
      ) : null}

      {provider.status === "active" ? (
        <form action={setProviderInactive} className="mt-6">
          <input name="providerId" type="hidden" value={provider.id} />
            <input name="expectedRevision" type="hidden" value={provider.revision} />
          <button
            type="submit"
            className="h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-800 transition hover:border-stone-950 hover:text-stone-950 focus:outline-none focus:ring-4 focus:ring-stone-100"
          >
            Set listing inactive
          </button>
        </form>
      ) : null}

      {provider.status === "inactive" ? (
        <form action={setProviderActive} className="mt-6">
          <input name="providerId" type="hidden" value={provider.id} />
            <input name="expectedRevision" type="hidden" value={provider.revision} />
          <button
            type="submit"
            className="h-11 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-4 focus:ring-emerald-100"
          >
            Set listing active
          </button>
        </form>
      ) : null}

      {!["pending_approval", "active", "inactive"].includes(provider.status) ? (
        <p className="mt-6 rounded-xl border border-dashed border-stone-300 px-4 py-5 text-sm leading-6 text-stone-600">
          No review action is available for this status.
        </p>
      ) : null}
    </article>
  );
}

function RatingModerationButton({
  label,
  providerId,
  ratingId,
  status,
  tone,
}: {
  label: string;
  providerId: string;
  ratingId: string;
  status: ProviderRatingModerationStatus;
  tone: "primary" | "neutral" | "danger";
}) {
  const className =
    tone === "primary"
      ? "bg-emerald-700 text-white hover:bg-emerald-800 focus:ring-emerald-100"
      : tone === "danger"
        ? "border border-red-200 text-red-700 hover:border-red-300 hover:bg-red-50 focus:ring-red-100"
        : "border border-stone-300 text-stone-800 hover:border-stone-950 hover:text-stone-950 focus:ring-stone-100";

  return (
    <form action={setProviderRatingModerationStatus}>
      <input name="providerId" type="hidden" value={providerId} />
      <input name="ratingId" type="hidden" value={ratingId} />
      <input name="moderationStatus" type="hidden" value={status} />
      <button
        type="submit"
        className={`min-h-11 rounded-xl px-3 text-xs font-semibold transition focus:outline-none focus:ring-4 ${className}`}
      >
        {label}
      </button>
    </form>
  );
}

function RatingModerationPanel({
  providerId,
  ratings,
}: {
  providerId: string;
  ratings: AdminProviderRatingRow[];
}) {
  return (
    <article
      id="ratings"
      className="admin-dashboard-section rounded-2xl border border-stone-200 bg-white p-5 sm:p-6"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
            Rating moderation
          </p>
          <h2 className="mt-2 text-xl font-semibold text-stone-950">
            Reviews and ratings
          </h2>
        </div>
        <p className="text-sm text-stone-500">
          {ratings.length} rating{ratings.length === 1 ? "" : "s"}
        </p>
      </div>

      {ratings.length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-stone-300 px-4 py-5 text-sm leading-6 text-stone-600">
          This provider has not received ratings yet.
        </p>
      ) : (
        <div className="mt-6 grid gap-4">
          {ratings.map((rating) => (
            <section
              key={rating.id}
              className="rounded-xl border border-stone-200 bg-stone-50 p-4"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-stone-950">
                      {rating.reviewer_name ?? "MyRealHub member"}
                    </p>
                    <RatingStatusBadge status={rating.moderation_status} />
                  </div>
                  <p className="mt-1 break-words text-sm text-stone-500">
                    {rating.reviewer_email ?? "No reviewer email"} ·{" "}
                    {formatDate(rating.updated_at)}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-sm font-semibold text-stone-800">
                  <StarRating rating={rating.rating} />
                  <span>{rating.rating}/5</span>
                </div>
              </div>

              <p className="mt-4 whitespace-pre-line text-sm leading-7 text-stone-700">
                {rating.review ?? "No written review."}
              </p>

              <div className="mt-4 flex flex-wrap gap-2 border-t border-stone-200 pt-4">
                {rating.moderation_status !== "visible" ? (
                  <RatingModerationButton
                    label="Make visible"
                    providerId={providerId}
                    ratingId={rating.id}
                    status="visible"
                    tone="primary"
                  />
                ) : null}
                {rating.moderation_status !== "hidden" ? (
                  <RatingModerationButton
                    label="Hide"
                    providerId={providerId}
                    ratingId={rating.id}
                    status="hidden"
                    tone="neutral"
                  />
                ) : null}
                {rating.moderation_status !== "removed" ? (
                  <RatingModerationButton
                    label="Mark removed"
                    providerId={providerId}
                    ratingId={rating.id}
                    status="removed"
                    tone="danger"
                  />
                ) : null}
              </div>
            </section>
          ))}
        </div>
      )}
    </article>
  );
}

export default async function AdminProviderReviewPage({
  params,
  searchParams,
}: AdminProviderReviewPageProps) {
  const profile = await requireProfileRole("admin");

  const { providerId } = await params;
  const query = await searchParams;
  const [provider, ratings] = await Promise.all([
    getProviderReviewProfile(providerId),
    getProviderRatings(providerId),
  ]);

  if (!provider) {
    notFound();
  }

  const reviewMessage = getReviewMessage(query.review);

  return (
    <DashboardShell
      navItems={adminProviderReviewNavItems}
      navLabel="Admin"
      signedInValue={profile.email ?? profile.fullName ?? "Admin account"}
    >
      <div className="grid gap-6">
        <DashboardHeader
          eyebrow="Provider review"
          title={getProviderName(provider)}
          description={getLocation(provider)}
          actions={
            <>
              <StatusBadge status={provider.status} />
              <Link
                href="/admin/dashboard#providers"
                className="inline-flex h-11 items-center justify-center rounded-xl border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-800 transition hover:border-stone-950 hover:text-stone-950"
              >
                Back to admin dashboard
              </Link>
            </>
          }
        />

        <div className="grid gap-4 md:grid-cols-3">
          <DashboardStatCard
            description="Current moderation state."
            label="Status"
            tone={provider.status === "active" ? "accent" : "warning"}
            value={statusLabels[provider.status]}
          />
          <DashboardStatCard
            description="Primary service category."
            label="Profession"
            value={provider.categoryName ?? "Not added"}
          />
          <DashboardStatCard
            description="Public ratings available for review."
            label="Ratings"
            value={ratings.length}
          />
        </div>

        <div className="grid gap-6">
          {provider.review_status === "pending_edit" ? (
            <p className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
              Pending edit. You are reviewing proposed changes. The approved listing stays active and public until you approve this edit.
            </p>
          ) : null}
          <ProviderReviewMessage
            message={reviewMessage}
            outcome={Array.isArray(query.review) ? query.review[0] : query.review}
          />

          {provider.rejection_reason ? (
            <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-800">
              {provider.rejection_reason}
            </p>
          ) : null}
        </div>

        <div className="grid min-w-0 gap-6">
          <div className="grid gap-6">
            <article
              id="profile"
              className="admin-dashboard-section rounded-2xl border border-stone-200 bg-white p-5 sm:p-6"
            >
              <h2 className="text-xl font-semibold text-stone-950">
                {provider.review_status === "pending_edit" ? "Proposed edit" : "Profile details"}
              </h2>
              <div className="mt-6 grid min-w-0 gap-6 sm:grid-cols-[7rem_minmax(0,1fr)]">
                <ProfileImage
                  src={provider.profile_image_url}
                  name={getProviderName(provider)}
                  alt={`${getProviderName(provider)} profile`}
                />

                <dl className="grid gap-5 sm:grid-cols-2">
                  <DetailItem label="Full name" value={provider.display_name} />
                  <DetailItem
                    label="Business name"
                    value={provider.business_name}
                  />
                  <DetailItem
                    label="Profession"
                    value={provider.categoryName}
                  />
                  <DetailItem label="Email" value={provider.email} />
                  <DetailItem label="Phone" value={provider.phone} />
                  <DetailItem label="Website" value={provider.website_url} />
                  <DetailItem label="City" value={provider.city} />
                  <DetailItem
                    label="State or region"
                    value={provider.province_state}
                  />
                  <DetailItem label="Country" value={provider.country} />
                  <DetailItem
                    label="Service area"
                    value={provider.service_area}
                  />
                  <DetailItem
                    label="Years experience"
                    value={provider.years_experience}
                  />
                  <DetailItem label="License" value={provider.license_number} />
                </dl>
              </div>

              <div className="mt-6 border-t border-stone-200 pt-6">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-stone-500">
                  Bio
                </h3>
                <p className="mt-3 break-words text-sm leading-7 text-stone-700">
                  {provider.bio ?? "No bio added."}
                </p>
              </div>

              <div className="mt-6 grid gap-6 border-t border-stone-200 pt-6 md:grid-cols-3">
                <div>
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-stone-500">
                    Service regions
                  </h3>
                  <div className="mt-3">
                    <TagList items={provider.serviceRegionNames} />
                  </div>
                </div>
                <div>
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-stone-500">
                    Languages
                  </h3>
                  <div className="mt-3">
                    <TagList items={provider.languageNames} />
                  </div>
                </div>
                <div>
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-stone-500">
                    Specialties
                  </h3>
                  <div className="mt-3">
                    <TagList items={provider.specialtyNames} />
                  </div>
                </div>
              </div>
            </article>
          </div>

          <div className="grid min-w-0 gap-6">
            <ReviewActions provider={provider} />

            <RatingModerationPanel providerId={provider.id} ratings={ratings} />

            <article className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
              <h2 className="text-xl font-semibold text-stone-950">Timeline</h2>
              <dl className="mt-5 grid gap-4">
                <DetailItem
                  label="Created"
                  value={formatDate(provider.created_at)}
                />
                <DetailItem
                  label="Submitted"
                  value={formatDate(provider.submitted_at)}
                />
                <DetailItem
                  label="Approved"
                  value={formatDate(provider.approved_at)}
                />
                <DetailItem
                  label="Updated"
                  value={formatDate(provider.updated_at)}
                />
              </dl>
            </article>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
