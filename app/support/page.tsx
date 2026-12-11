import type { Metadata } from "next";
import Link from "next/link";
import { ContactDetails } from "@/components/legal/contact-details";
import { InformationPage, type InformationSection } from "@/components/legal/information-page";
import { PUBLIC_SITE_URL, supportEmailHref } from "@/lib/public-information";

export const metadata: Metadata = {
  title: "Support | MyRealHub",
  description: "Contact MyRealHub for account help, privacy requests and content reports. No login is required to email the team.",
  alternates: { canonical: `${PUBLIC_SITE_URL}/support` },
};

const sections: InformationSection[] = [
  {
    id: "contact",
    title: "Contact the team",
    content: <>
      <p>Contact MyRealHub for account, listing or privacy help using the email address below. You do not need to sign in to email the team.</p>
      <ContactDetails />
      <p>Email links open a draft in your email app. Your request is sent only when you send that email. If no email app opens, copy the address into your preferred email service.</p>
      <p>Check your junk or spam folder for replies.</p>
    </>,
  },
  {
    id: "account-help",
    title: "Account and listing help",
    content: <>
      <p>Include the email associated with your account, a short description of the issue and the public page URL, if relevant.</p>
      <ul>
        <li><Link href="/forgot-password">Request a password reset</Link> if you cannot log in. Keep the password and reset link private.</li>
        <li><a href={supportEmailHref()}>Email account or listing support</a> if you are locked out, need a correction, or have a question about listing review.</li>
        <li>Providers can manage their public listing and its visibility in their account. Setting a listing inactive hides it from the directory; it is different from deleting the account.</li>
      </ul>
      <p>MyRealHub reviews listing information before publication. This review does not independently verify a provider&apos;s identity, licence or insurance. Before hiring, confirm the qualifications and arrangements relevant to your needs directly with the provider.</p>
    </>,
  },
  {
    id: "privacy-requests",
    title: "Privacy and personal data requests",
    content: <>
      <p>You can ask about how your information is used, request a correction, request access or a copy of your personal information, or request account deletion.</p>
      <ul>
        <li><a href={supportEmailHref("privacy")}>Ask a privacy question or request a correction</a>.</li>
        <li><a href={supportEmailHref("export")}>Request access or a copy of your personal information</a>.</li>
        <li><a href={supportEmailHref("deletion")}>Request account deletion</a>.</li>
      </ul>
      <p>These links prepare an email; they do not automatically export information or delete an account. Send from your account email when possible and tell us what you need. We may need to verify that the request concerns your account before providing information or making changes.</p>
      <p>We will explain any applicable limits, information that needs to be retained, and the next steps for your request. Read the <Link href="/privacy#retention">Privacy Policy&apos;s retention section</Link> for how account information and historical copies are handled.</p>
    </>,
  },
  {
    id: "report-content",
    title: "Report a listing, review or message",
    content: <>
      <p><a href={supportEmailHref("report")}>Email a content report</a> if you believe content is misleading, abusive, impersonating someone, infringing your rights or exposing private information.</p>
      <p>Include the public MyRealHub page URL where available, the provider or conversation concerned, the specific content and why you are reporting it. Include only the evidence needed to understand the concern. A report asks the team to review the content; it does not automatically remove it.</p>
      <p>We review the relevant content and may ask for more information. We may restrict visibility while a serious concern is assessed. Content reports are handled by email; follow up in the same thread and quote any case reference we provide.</p>
      <p>If your concern is about a review or removal decision affecting your own content, use the same contact route to explain the correction or review you are requesting.</p>
      <p>Explain what you believe was missed or corrected when asking for another review. We will consider the information and explain the outcome where appropriate, while protecting other people&apos;s private information.</p>
    </>,
  },
  {
    id: "feedback",
    title: "Bugs, suggestions and existing reports",
    content: <>
      <p>If you can sign in, <Link href="/feedback">send feedback through MyRealHub</Link> to report a bug or suggest an improvement. You can follow the report&apos;s status and the team&apos;s reply in <Link href="/feedback/history">My feedback</Link>.</p>
      <p>The feedback form requires an account. Email support remains available if you cannot sign in or prefer to contact the team directly.</p>
    </>,
  },
  {
    id: "safe-contact",
    title: "What to include safely",
    content: <>
      <p>Do not email your password, authentication codes, confirmation or password-reset links, payment-card details, or unnecessary identity documents.</p>
      <p>Before attaching a screenshot, remove unrelated personal information and private details belonging to other people. Send a public page URL rather than a link containing a login or recovery token.</p>
      <p>Support messages are handled through the nominated email inboxes. See the <Link href="/privacy">Privacy Policy</Link> for information about service providers and processing locations.</p>
    </>,
  },
];

export default function SupportPage() {
  return <InformationPage title="Support" path="/support" sections={sections}
    introduction="Account help, privacy requests and content concerns. Contact the MyRealHub team by email, even when you cannot log in." />;
}
