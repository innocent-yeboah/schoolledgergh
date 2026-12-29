import { ParentPortal } from "@/components/parent-portal";

export const dynamic = "force-dynamic";

export default async function ParentPortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ParentPortal token={token} />;
}
