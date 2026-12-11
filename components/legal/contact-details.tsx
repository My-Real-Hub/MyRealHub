import {
  OPERATING_LOCATION,
  SUPPORT_EMAIL,
  supportEmailHref,
  type SupportTopic,
} from "@/lib/public-information";

export function ContactDetails({ topic = "support" }: { topic?: SupportTopic }) {
  return (
    <div className="space-y-3 rounded-xl border border-emerald-100 bg-emerald-50/50 p-4 sm:p-5">
      <p className="font-semibold text-stone-950">MyRealHub · {OPERATING_LOCATION}</p>
      <dl className="space-y-2">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-stone-500">Support and privacy email</dt>
          <dd><a className="break-all" href={supportEmailHref(topic)}>{SUPPORT_EMAIL}</a></dd>
        </div>
      </dl>
    </div>
  );
}
