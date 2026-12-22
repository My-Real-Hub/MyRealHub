import type { ReactNode } from "react";
import { privatePageMetadata } from "@/lib/seo";

export const metadata = privatePageMetadata("Customer dashboard");

export default function PrivateLayout({ children }: { children: ReactNode }) {
  return children;
}
