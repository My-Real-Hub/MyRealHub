import type { ReactNode } from "react";
import Link from "next/link";
import {
  informationLinks,
  POLICY_UPDATED_DATE,
  POLICY_UPDATED_LABEL,
} from "@/lib/public-information";

export type InformationSection = {
  id: string;
  title: string;
  content: ReactNode;
};

export function InformationPage({
  title,
  introduction,
  path,
  sections,
  draft = false,
}: {
  title: string;
  introduction: string;
  path: (typeof informationLinks)[number]["href"];
  sections: readonly InformationSection[];
  draft?: boolean;
}) {
  return (
    <div className="mx-auto w-full max-w-6xl px-6 py-10 sm:py-14">
      <header className="max-w-3xl">
        <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
          MyRealHub
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-stone-950 sm:text-4xl">
          {title}
        </h1>
        <p className="mt-4 text-base leading-7 text-stone-600">{introduction}</p>
        <p className="mt-4 text-sm text-stone-500">
          Last updated <time dateTime={POLICY_UPDATED_DATE}>{POLICY_UPDATED_LABEL}</time>
        </p>
        {draft ? <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
          <strong>Draft for review.</strong> This policy text is being finalized.
        </p> : null}
      </header>

      <nav aria-label="Policies and support" className="mt-7 flex flex-wrap gap-2">
        {informationLinks.map(link => (
          <Link key={link.href} href={link.href}
            aria-current={path === link.href ? "page" : undefined}
            className={`inline-flex min-h-11 items-center justify-center rounded-xl border px-4 py-2 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
              path === link.href
                ? "border-emerald-700 bg-emerald-700 text-white"
                : "border-stone-200 bg-white text-stone-700 hover:border-emerald-700"
            }`}>
            {link.label}
          </Link>
        ))}
      </nav>

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label="On this page" className="rounded-2xl border border-stone-200 bg-white p-5 lg:sticky lg:top-28">
          <p className="font-semibold text-stone-950">On this page</p>
          <ul className="mt-3 space-y-1">
            {sections.map(section => (
              <li key={section.id}>
                <a href={`#${section.id}`}
                  className="block rounded-lg px-2 py-2 text-sm leading-6 text-stone-600 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-emerald-700">
                  {section.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <article aria-label={title} className="min-w-0 rounded-2xl border border-stone-200 bg-white px-5 sm:px-8">
          {sections.map(section => (
            <section key={section.id} id={section.id} aria-labelledby={`${section.id}-heading`}
              className="scroll-mt-28 border-b border-stone-200 py-7 last:border-b-0 sm:py-8">
              <h2 id={`${section.id}-heading`} className="text-xl font-semibold tracking-tight text-stone-950">
                {section.title}
              </h2>
              <div className="mt-4 space-y-4 text-sm leading-7 text-stone-700 [&_a]:font-medium [&_a]:text-emerald-800 [&_a]:underline [&_a]:underline-offset-4 [&_a]:wrap-anywhere [&_li]:pl-1 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
                {section.content}
              </div>
            </section>
          ))}
        </article>
      </div>
    </div>
  );
}
