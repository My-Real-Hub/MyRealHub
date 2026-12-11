import Link from "next/link";

export function ListingReviewNotice() {
  return (
    <aside aria-label="About listing review" className="rounded-xl border border-stone-200 bg-stone-50 p-4 text-sm leading-6 text-stone-600">
      <p>Listing approval is a review of information for publication. MyRealHub does not independently verify a provider&apos;s identity, licence, qualifications or insurance.</p>
      <p className="mt-2">Check credentials and suitability directly before hiring. <Link href="/terms#provider-listings" className="font-medium text-emerald-800 underline underline-offset-2">About listing review</Link></p>
    </aside>
  );
}
