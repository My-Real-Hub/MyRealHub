import type { Metadata } from "next";
import Link from "next/link";
import { ContactDetails } from "@/components/legal/contact-details";
import { InformationPage, type InformationSection } from "@/components/legal/information-page";
import { OPERATING_LOCATION, PUBLIC_SITE_URL } from "@/lib/public-information";

export const metadata: Metadata = {
  title: "Terms of Service | MyRealHub",
  description: "Rules for MyRealHub accounts, provider listings, inquiries, reviews and responsible use of the directory.",
  alternates: { canonical: `${PUBLIC_SITE_URL}/terms` },
  robots: { index: false, follow: true },
};

const sections: InformationSection[] = [
  {
    id: "the-service",
    title: "About the service",
    content: <>
      <p>MyRealHub is based in {OPERATING_LOCATION}. Contact the MyRealHub team through Support about this service or these Terms.</p>
      <p>MyRealHub is a directory and communication service for people looking for real estate services and providers advertising those services in Canada. These Terms describe the conditions for using the website, accounts, listings, inquiries, reviews and feedback features.</p>
      <p>Read the <Link href="/privacy">Privacy Policy</Link> for how information is handled and <Link href="/support">Support</Link> for contact and reporting routes.</p>
    </>,
  },
  {
    id: "accounts",
    title: "Your account and responsibilities",
    content: <>
      <p>To create or use an account, you must have reached the age of majority where you live and be able to enter into these Terms. If you have not reached that age, do not register for an account.</p>
      <p>Provide accurate account information and keep it up to date. Use an email address you control, protect your login credentials and report suspected unauthorized access through Support.</p>
      <p>If you act for a business, you must have authority to publish its information and communicate on its behalf. You may use only the permissions provided to your account; do not impersonate another person or attempt to obtain administrator access.</p>
    </>,
  },
  {
    id: "provider-listings",
    title: "Provider listings and review",
    content: <>
      <p>Providers are responsible for the accuracy of their descriptions, service areas, contact details, photos, experience and any licence or qualification information they supply. Keep your listing current and publish only material you are entitled to use.</p>
      <p>MyRealHub approval means that listing information has been reviewed for publication. It does not mean we have independently verified the provider&apos;s identity, licence, qualifications, insurance or suitability for a particular job.</p>
      <p>Before hiring, make your own inquiries about the provider&apos;s qualifications, any applicable licence or insurance, pricing and suitability. A rating, review or directory placement is not a guarantee of quality, availability or results.</p>
      <p>An active listing can stay public while proposed edits are reviewed. Providers can set their listing inactive. Drafts, rejected content and proposed changes may be retained for the account and review process as described in the Privacy Policy.</p>
    </>,
  },
  {
    id: "provider-arrangements",
    title: "Arrangements with providers",
    content: <>
      <p>Discuss the scope of work, fees, qualifications, timing and any contract directly with the provider. MyRealHub&apos;s directory and messaging features do not themselves create a service contract between you and a provider.</p>
      <p>MyRealHub is not the provider of the professional or trade services described in a listing. Directory information is not personalized legal, mortgage, financial or other professional advice. Obtain advice and services from an appropriately qualified professional where needed.</p>
      <p>External provider websites and email services operate separately from MyRealHub. Review their terms and privacy practices when using them.</p>
    </>,
  },
  {
    id: "acceptable-use",
    title: "Responsible use",
    content: <>
      <p>Use the service lawfully and respect other users. You must not:</p>
      <ul>
        <li>Post false or misleading listings or reviews, impersonate someone, or claim credentials or permissions you do not have.</li>
        <li>Send spam, harassment, threats, fraudulent inquiries or unlawful discriminatory content.</li>
        <li>Publish someone else&apos;s private information or infringe their intellectual-property or other rights.</li>
        <li>Upload malicious content, share authentication secrets, or try to read another account&apos;s private information.</li>
        <li>Bypass permissions, abuse limits, upload controls or other safeguards, or use automation to overwhelm the service.</li>
      </ul>
      <p>Rate limits may temporarily restrict legitimate activity as well as misuse. Follow the retry guidance shown in the app; repeated clicking or creating another account to bypass a limit is not an appropriate retry.</p>
    </>,
  },
  {
    id: "content",
    title: "Your content and reviews",
    content: <>
      <p>You retain your rights in content you submit. You give MyRealHub permission to store, reproduce, format, display and deliver that content as needed to provide the features you use, review reports, maintain security and meet applicable retention obligations.</p>
      <p>A public listing or visible review can be read by others. An inquiry or reply is shared with its intended participants and may also be delivered through email. Only submit information you have the right to share, including images, business names and details about other people.</p>
      <p>Reviews should reflect an honest, relevant experience. Do not post fabricated experiences, undisclosed impersonation or personal attacks. Contact Support if you believe a review or other content requires correction or removal.</p>
      <p>Member ratings and reviews are not independently verified purchases or a verification of the provider&apos;s credentials.</p>
    </>,
  },
  {
    id: "messages",
    title: "Inquiries and delivery status",
    content: <>
      <p>An inquiry saved in MyRealHub is separate from its email notification. A queued or failed email does not necessarily mean the inquiry was lost. Use the saved conversation rather than submitting another inquiry solely because an email has not arrived.</p>
      <p>Email-service acceptance does not guarantee inbox placement, that the recipient has read the message, or that the provider will respond. Availability and response times depend on the recipient and the services involved.</p>
      <p>Keep passwords, authentication links and unnecessary sensitive information out of messages and attachments. This directory is not an emergency contact service.</p>
    </>,
  },
  {
    id: "reports-and-moderation",
    title: "Reports, moderation and account restrictions",
    content: <>
      <p>Use <Link href="/support#report-content">Support&apos;s content-report route</Link> to raise concerns about a listing, review or message. Identify the content and explain the concern. Reports are reviewed; submitting one does not automatically remove another person&apos;s content.</p>
      <p>We may decline a listing or edit, hide or remove content, or restrict account access where necessary to address inaccurate content, violations of these Terms, security concerns or applicable legal requirements.</p>
      <p>We may retain relevant records to review a report or respond to a dispute as described in the Privacy Policy. Contact Support to explain a correction or request review of a decision affecting your content or account.</p>
      <p>We consider the reported content, relevant context and any correction provided. Where appropriate, we may temporarily restrict content while reviewing a concern and explain the decision to the affected person. A report alone is not proof of a violation.</p>
    </>,
  },
  {
    id: "closing-account",
    title: "Closing an account",
    content: <>
      <p>You can stop using MyRealHub and <Link href="/support#privacy-requests">request account deletion through Support</Link>. We may need to verify the account and explain any information that needs to be retained before completing a request.</p>
      <p>Setting a provider listing inactive hides it from the directory; it does not delete the account. Historical conversations, feedback, sent email copies, uploaded files and backups have separate handling, explained in the <Link href="/privacy#retention">Privacy Policy</Link>.</p>
    </>,
  },
  {
    id: "availability-and-rights",
    title: "Availability and your legal rights",
    content: <>
      <p>We aim to operate MyRealHub with reasonable care. Website access, search results, external services and messages may be affected by maintenance, outages or errors. We cannot promise uninterrupted service or the accuracy of every statement supplied by a provider or reviewer.</p>
      <p>Nothing in these Terms excludes responsibilities, consumer protections or other rights and remedies that cannot lawfully be excluded or waived. Statements about service limitations are subject to those rights.</p>
    </>,
  },
  {
    id: "questions-and-law",
    title: "Questions and applicable law",
    content: <>
      <p>Contact us about an account issue, these Terms or a complaint. We will consider the concern and explain the relevant next steps.</p>
      <ContactDetails />
      <p>These Terms are governed by applicable Ontario law and the federal laws of Canada applicable there, subject to mandatory protections and rights available where you live. This does not prevent you from using a regulator, court or other remedy available to you under applicable law.</p>
    </>,
  },
  {
    id: "changes",
    title: "Changes to these Terms",
    content: <>
      <p>We will update the date on this page when the Terms change. Material changes may require additional notice or agreement before they apply. Contact Support if you have a question about an earlier version or a change affecting your account.</p>
    </>,
  },
];

export default function TermsPage() {
  return <InformationPage title="Terms of Service" path="/terms" sections={sections} draft
    introduction="The directory's role, your responsibilities, and the rules for listings, conversations, reviews and account use." />;
}
