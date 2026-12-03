import { LoginForm } from "@/components/auth/auth-forms";
import { ACCOUNT_PROFILE_ERROR } from "@/lib/auth/account";
import { getSafeRedirectPath } from "@/lib/auth/redirects";

type LoginPageProps = {
  searchParams: Promise<{
    next?: string | string[];
    reason?: string | string[];
    auth?: string | string[];
  }>;
};

function getSearchParam(value: string | string[] | undefined) {
  const rawValue = Array.isArray(value) ? value[0] : value;

  return rawValue?.trim() ?? "";
}

export default async function LogInPage({ searchParams }: LoginPageProps) {
  const query = await searchParams;
  const redirectTo = getSafeRedirectPath(getSearchParam(query.next));
  const reason = getSearchParam(query.reason);
  const showSavePrompt = reason === "save-provider";
  const showContactPrompt = reason === "contact-provider";
  const auth = getSearchParam(query.auth);
  const authMessage =
    auth === "password-updated"
      ? "Your password was changed. Log in with your new password."
      : auth === "profile-unavailable"
        ? ACCOUNT_PROFILE_ERROR
        : auth === "email-change-pending"
          ? "This confirmation was accepted. Follow the confirmation link in your other email inbox to finish changing your address. Your current address stays in use until then."
          : auth === "email-change-expired"
            ? "This email-change link could not be verified. Log in and request a fresh email change from Settings if it is still needed."
            : auth === "confirmation-expired"
              ? "This email link could not be verified. For a password reset, use Forgot password to request a fresh link in this browser. For email confirmation, try logging in or request a new confirmation below."
              : null;
  const informationalNotice = ["password-updated", "email-change-pending"].includes(auth);

  return (
    <section className="mx-auto grid w-full max-w-6xl gap-8 px-6 py-12 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
          Log In
        </p>
        <h1 className="mt-3 text-3xl font-semibold text-stone-950">
          Access your MyRealHub account
        </h1>
        <p className="mt-4 text-base leading-7 text-stone-600">
          Log in with the email and password you used to create your MyRealHub
          account.
        </p>
        {showSavePrompt ? (
          <p className="mt-5 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-900">
            Log in to save this provider to your dashboard.
          </p>
        ) : null}
        {showContactPrompt ? (
          <p className="mt-5 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-900">
            Log in to send this provider a contact request. We&apos;ll bring you
            back to their profile after you sign in.
          </p>
        ) : null}
      </div>

      <div className="space-y-4">
        {authMessage ? (
          <p
            role={informationalNotice ? "status" : "alert"}
            className={`rounded-md border px-4 py-3 text-sm leading-6 ${informationalNotice ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}
          >
            {authMessage}
          </p>
        ) : null}
        <LoginForm
          reason={reason}
          redirectTo={redirectTo}
          allowResendConfirmation={auth === "confirmation-expired"}
        />
      </div>
    </section>
  );
}
