import type { ReactNode } from "react";

type FeedbackLinkProps = {
  ariaCurrent?: "page";
  className?: string;
  children?: ReactNode;
};

export function FeedbackLink({
  ariaCurrent,
  className,
  children = "Feedback",
}: FeedbackLinkProps) {
  return (
    <a
      href="/feedback"
      aria-current={ariaCurrent}
      className={className}
    >
      {children}
    </a>
  );
}
