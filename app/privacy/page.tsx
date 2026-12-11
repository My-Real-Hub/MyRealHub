import type { Metadata } from "next";
import Link from "next/link";
import { ContactDetails } from "@/components/legal/contact-details";
import { InformationPage, type InformationSection } from "@/components/legal/information-page";
import { OPERATING_LOCATION, PUBLIC_SITE_URL } from "@/lib/public-information";

export const metadata: Metadata = {
  title: "Privacy Policy | MyRealHub",
  description: "How MyRealHub handles account, listing, conversation, feedback and location information, and how to contact the team about privacy.",
  alternates: { canonical: `${PUBLIC_SITE_URL}/privacy` },
  robots: { index: false, follow: true },
};

const sections: InformationSection[] = [
  {
    id: "contact",
    title: "Who to contact about privacy",
    content: <>
      <p>MyRealHub is based in {OPERATING_LOCATION}. Contact the MyRealHub team about privacy using the email address below.</p>
      <p>This policy describes information handled through the MyRealHub directory, account features, inquiries, reviews, feedback and support correspondence.</p>
      <ContactDetails topic="privacy" />
      <p>Contact MyRealHub about privacy questions, corrections, access, exports or account deletion.</p>
    </>,
  },
  {
    id: "information",
    title: "Information we handle",
    content: <>
      <ul>
        <li><strong>Account information:</strong> name, email, account role, authentication/session information and any phone number, biography or account photo you provide.</li>
        <li><strong>Provider listings:</strong> business and display names, biography, public contact details, website, photo, service location/coverage, languages, specialties, experience and any licence number supplied for the listing. We also hold proposed edits and review decisions separately from the published listing.</li>
        <li><strong>Inquiries and conversations:</strong> sender name, email, optional phone number, subject, message text, replies, delivery/read status and timestamps. Historical messages can retain the sender details and photo reference from when they were sent.</li>
        <li><strong>Saved providers, ratings and reviews:</strong> saved-provider links, ratings, review text, account association and moderation information.</li>
        <li><strong>Feedback and support:</strong> report title/body, reporter details, an optional page URL and screenshot, the team&apos;s reply, internal review notes and email correspondence.</li>
        <li><strong>Location and technical information:</strong> an address or postal code you search, a map position or optional device coordinates, network/browser request information, session cookies and security/retry identifiers.</li>
      </ul>
      <p>Only include information needed for your inquiry or report. Avoid sending passwords, authentication links, financial account details or unnecessary personal information about other people. Uploaded images can contain original file metadata; remove private details before uploading.</p>
    </>,
  },
  {
    id: "purposes",
    title: "Why we use information",
    content: <>
      <p>We use information to create and maintain accounts, authenticate users, publish and review provider listings, match searches to service areas, save providers, deliver inquiries and replies, display reviews, respond to feedback/support and handle privacy requests.</p>
      <p>We also use technical and operational records to enforce permissions, limit spam and excessive requests, prevent duplicate submissions, recover failed notifications and investigate problems or misuse. This can include account identifiers, action/timestamp records and a keyed representation of a network address.</p>
      <p>Some information is necessary for the feature you choose. For example, contacting a provider requires sharing the inquiry and your sender details with that provider. You can choose not to use optional features such as device location or screenshot attachments.</p>
    </>,
  },
  {
    id: "public-information",
    title: "What is public and what is private",
    content: <>
      <p>An active provider listing is public, including the contact information, licence number and other details published on it. A visible written review can show the reviewer&apos;s account name. Check these fields before you publish them.</p>
      <p>Account settings and private inboxes are access-controlled. However, account and listing photos use public image URLs: anyone who has the URL can view the image. A private account-settings screen does not make an uploaded account photo private.</p>
      <p>Feedback reports and screenshots are available to the reporter and authorized team members. The team&apos;s internal notes are separate from the reply shown to the reporter. An expiring screenshot link limits access through that link; it does not delete the stored image.</p>
      <p>A provider&apos;s private notification email is separate from the contact details on the public listing and is not displayed to the customer by the inquiry feature. If a provider replies directly from their own email service, their reply address may become visible to the recipient.</p>
    </>,
  },
  {
    id: "sharing",
    title: "Who receives information",
    content: <>
      <p>When you send an inquiry, the provider receives its message and sender details. Initial inquiry notifications and email relays can include the full inquiry, your name, email and any phone number you supply. Other conversation participants receive the replies you send in that conversation.</p>
      <p>We use these services to operate MyRealHub:</p>
      <ul>
        <li><strong>Supabase:</strong> authentication, application database records and uploaded files.</li>
        <li><strong>Vercel:</strong> website hosting and server-side request processing.</li>
        <li><strong>Resend:</strong> account emails and inquiry notification/relay delivery.</li>
        <li><strong>Geoapify:</strong> address search and reverse geocoding.</li>
        <li><strong>Map tile services:</strong> the browser requests tiles for the area displayed on a map. The current map uses OpenStreetMap tiles.</li>
        <li><strong>Google/Gmail:</strong> the support and privacy inboxes listed on this site.</li>
      </ul>
      <p>Service providers process the information needed for their role. For example, email delivery involves recipient addresses and email content; map tile requests involve browser/network information and the map area. A provider or customer&apos;s own email service can also hold a copy of delivered correspondence.</p>
      <p>Authorized team members may access information to operate the service, assist users, review reports, enforce platform rules or handle a lawful request. Information may also be disclosed where required or permitted by applicable law, or to carry out a request you make.</p>
    </>,
  },
  {
    id: "processing-locations",
    title: "Processing outside Canada",
    content: <>
      <p>MyRealHub operates from Ontario, Canada. Our primary Supabase database is currently hosted in the United States. Hosting, email, mapping and support services may also process or store information outside Canada.</p>
      <p>Information processed in another country is subject to that country&apos;s laws and may be accessible to its courts or public authorities under those laws. Contact us if you have questions about a service provider or the processing of your information.</p>
    </>,
  },
  {
    id: "location-and-browser",
    title: "Location, cookies and browser storage",
    content: <>
      <p>Address searches and map positions are sent through MyRealHub to Geoapify to find an address or service area. The Use my current location option asks your browser for permission and can provide precise device coordinates. You can instead type an address or place the pin manually. Selected coordinates are not automatically added to an inquiry.</p>
      <p>We use session cookies for authentication and browser storage for tab-scoped submission/retry identifiers. Those retry records contain identifiers and digests rather than message text or uploaded image bytes. Unsent message drafts are kept in the open page&apos;s memory.</p>
      <p>Directory filter URLs, browser history and service request logs may contain search context. Blocking session cookies can prevent login or other account features. Browser settings control cookies and device-location permission; clearing browser state does not delete information already saved by the service.</p>
    </>,
  },
  {
    id: "choices",
    title: "Your choices and corrections",
    content: <>
      <p>You can edit account details and provider listing information through the relevant settings. Proposed changes to an approved listing can require review before publication. Changing an account email requires confirmation and does not automatically publish a different business contact address.</p>
      <p>Providers can manage contact and email-alert preferences and set a listing inactive. Turning off optional inquiry alerts does not stop account-security emails or recall messages already delivered. A listing set to inactive remains stored.</p>
      <p>You can decline optional location permission, omit optional fields and contact us to ask about correction, withdrawal of consent for optional uses, access or deletion. If a change would prevent a feature from working or some information needs to be retained, we will explain the relevant limitation.</p>
    </>,
  },
  {
    id: "account-eligibility",
    title: "Account eligibility",
    content: <>
      <p>MyRealHub accounts are for adults who have reached the age of majority where they live. The account service is not intended for children or people who have not reached that age.</p>
      <p>Contact our privacy contact if you believe information about someone under the eligible age has been provided through the service, so the situation and appropriate next steps can be reviewed.</p>
    </>,
  },
  {
    id: "retention",
    title: "Retention and historical copies",
    content: <>
      <p>Retention depends on the information&apos;s purpose, account activity, support or dispute needs and applicable legal requirements. Business records such as accounts, listings, conversations, reviews and feedback do not currently have a single fixed automatic expiry period.</p>
      <p>The draft cleanup schedule makes unused uploads eligible after 24 hours and feedback screenshots eligible 90 days after the report is resolved or closed. Temporary export copies are targeted for removal seven days after delivery. We check whether a file is still used and whether a request, dispute or other retention requirement needs it before removal. These draft periods remain subject to final review before the schedule takes effect.</p>
      <p>Some security and delivery-operation records have shorter cleanup windows. Those technical cleanup rules do not delete the original inquiry, feedback, email snapshot or uploaded file.</p>
      <p>Deleting an account link can leave historical names, contact details and text in conversations or feedback. Deactivating a listing or replacing a photo does not by itself delete all related records or old image files. Contact us about the specific information you want removed so its copies and any retention requirements can be assessed.</p>
      <p>Our account-closure procedure removes the departing account&apos;s identity and authored content while preserving the other participant&apos;s conversation history. A conversation may be closed to further replies. Information quoted in someone else&apos;s content, shared files and any information that must be retained need separate review; we will explain the scope of the action taken.</p>
      <p>Information may also remain temporarily in backups or service logs, or in copies controlled by email recipients or other service providers. We cannot recall an email from another person&apos;s inbox or erase copies independently retained by them.</p>
    </>,
  },
  {
    id: "requests",
    title: "Access, export, deletion and complaints",
    content: <>
      <p>Use the <Link href="/support#privacy-requests">privacy request links on Support</Link> or email the contact listed above to ask for access, a correction, a copy of your personal information or account deletion. Include your account email and describe the request; do not include your password.</p>
      <p>We may need to confirm your identity and the account concerned before taking action. We will explain the next steps, any applicable restrictions, and information that must be retained. Other people&apos;s private information, security material and administrative records may require separate assessment before information can be provided.</p>
      <p>Raise privacy concerns with our primary contact first if you would like us to investigate. You may also contact the <a href="https://www.priv.gc.ca/en/report-a-concern/">Office of the Privacy Commissioner of Canada</a> or the privacy regulator responsible for your concern.</p>
    </>,
  },
  {
    id: "safeguards-and-updates",
    title: "Safeguards and policy updates",
    content: <>
      <p>We use authentication, role-based access controls, private storage for feedback screenshots and limits on excessive requests. These controls reduce risk; no online service can promise absolute security. Report suspected account misuse through <Link href="/support">Support</Link> and keep your login details private.</p>
      <p>When our practices change, we will update this page and its date. We will provide additional notice or seek consent where required for a change. Contact us if you need information about an earlier policy or a change affecting your information.</p>
    </>,
  },
];

export default function PrivacyPage() {
  return <InformationPage title="Privacy Policy" path="/privacy" sections={sections} draft
    introduction="What information MyRealHub handles, how it is shared, and the choices and contact routes available to you." />;
}
