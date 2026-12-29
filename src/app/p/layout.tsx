import type { Metadata } from "next";
import { pageRobots } from "@/lib/seo/indexing";

export const metadata: Metadata = {
  title: "Fee page · SchoolLedger GH",
  robots: pageRobots,
  referrer: "no-referrer",
};

export const dynamic = "force-dynamic";

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return children;
}
