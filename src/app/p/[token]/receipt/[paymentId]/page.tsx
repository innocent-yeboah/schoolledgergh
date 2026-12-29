import { ParentReceipt } from "@/components/parent-receipt";

export const dynamic = "force-dynamic";

export default async function ParentReceiptPage({ params }: { params: Promise<{ token: string; paymentId: string }> }) {
  const { token, paymentId } = await params;
  return <ParentReceipt token={token} paymentId={paymentId} />;
}
