export const PUBLIC_SITE_URL = "https://myrealhub.ca";
export const POLICY_UPDATED_DATE = "2026-12-11";
export const POLICY_UPDATED_LABEL = "December 11, 2026";
export const OPERATING_LOCATION = "Ontario, Canada";
export const SUPPORT_EMAIL = "myrealhub2026@gmail.com";

export const informationLinks = [
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms of Service" },
  { href: "/support", label: "Support" },
] as const;

const supportTopics = {
  support: {
    subject: "MyRealHub support request",
    body: "Account email (if applicable):\r\nPublic page URL (if applicable):\r\nHow can we help?\r\n",
  },
  privacy: {
    subject: "MyRealHub privacy question",
    body: "Account email (if applicable):\r\nYour privacy question or correction request:\r\n",
  },
  export: {
    subject: "MyRealHub personal data access or export request",
    body: "Account email:\r\nWhat information would you like to access or receive a copy of?\r\n",
  },
  deletion: {
    subject: "MyRealHub account deletion request",
    body: "Account email:\r\nPlease describe your account deletion request:\r\n",
  },
  report: {
    subject: "MyRealHub content report",
    body: "Public MyRealHub page URL:\r\nReview or conversation reference, if known (no sign-in links):\r\nWhat content are you reporting, and why?\r\nHow can we contact you?\r\n",
  },
} as const;

export type SupportTopic = keyof typeof supportTopics;

// Fixed destinations and prompts only: never copy session data or URL parameters
// into an email draft. RFC 6068 query values use percent-encoded spaces, not '+'.
export function supportEmailHref(topic: SupportTopic = "support") {
  const { subject, body } = supportTopics[topic];
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
