import type { FeeStatus } from "@/lib/types";

export type PortalPayment = {
  id: string;
  receiptNo: string;
  amount: number;
  method: string;
  paidOn: string;
  txnId: string;
  term: string;
  academicYear: string;
};

export type PortalSnapshot = {
  schoolName: string;
  schoolMotto: string;
  schoolPhone: string;
  studentName: string;
  className: string;
  term: string;
  academicYear: string;
  termFee: number;
  amountPaid: number;
  balance: number;
  status: FeeStatus;
  payRef: string;
  momoNumber: string;
  momoMerchantName: string;
  payments: PortalPayment[];
  earlierPayments: PortalPayment[];
};

export type PortalView = PortalSnapshot & {
  paystackEnabled: boolean;
};

export type PortalPayFallback = {
  kind: "fallback";
  momoNumber: string;
  momoMerchantName: string;
  payRef: string;
  amount: number;
  schoolName: string;
  missingMomoDetails: boolean;
  cashNote: string;
  reason: string;
};

export type PortalPayCheckout = {
  kind: "checkout";
  url: string;
  reference: string;
  amount: number;
};

export type PortalPayResult = PortalPayFallback | PortalPayCheckout;
