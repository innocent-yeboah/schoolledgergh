export type PaymentLinkRow = {
  studentId: string;
  schoolId: string;
  amount: number;
  status: "pending" | "paid";
  subaccountCode: string | null;
};

export type SettleInput = {
  reference: string;
  amountCedis: number;
  currency: string;
  status: string;
  channel: string;
  metadataStudentId: string | null;
  metadataSchoolId: string | null;
  chargeSubaccountCode: string | null;
  expectedSubaccountCode: string | null;
  link: PaymentLinkRow | null;
  existingPayment: boolean;
  outstanding: number;
};

export type SettleDecision =
  | { action: "duplicate" }
  | { action: "ignore"; reason: string }
  | { action: "record"; amount: number; method: string };

export function decideSettlement(input: SettleInput): SettleDecision {
  if (input.status !== "success") return { action: "ignore", reason: "Charge is not successful." };
  if (input.currency !== "GHS") return { action: "ignore", reason: "Currency is not GHS." };
  if (!Number.isFinite(input.amountCedis) || input.amountCedis <= 0) {
    return { action: "ignore", reason: "Charge amount is not a positive cedi amount." };
  }
  if (!input.link) return { action: "ignore", reason: "Unknown payment reference." };
  if (input.existingPayment || input.link.status === "paid") return { action: "duplicate" };
  if (!input.expectedSubaccountCode) {
    return { action: "ignore", reason: "School has no verified Paystack subaccount." };
  }
  if (!input.chargeSubaccountCode) {
    return { action: "ignore", reason: "Charge did not settle to a school subaccount." };
  }
  if (input.chargeSubaccountCode !== input.expectedSubaccountCode) {
    return { action: "ignore", reason: "Charge subaccount does not match the school." };
  }
  if (input.link.subaccountCode && input.link.subaccountCode !== input.expectedSubaccountCode) {
    return { action: "ignore", reason: "Payment link subaccount does not match the school." };
  }
  if (input.metadataStudentId && input.metadataStudentId !== input.link.studentId) {
    return { action: "ignore", reason: "Student does not match the payment link." };
  }
  if (input.metadataSchoolId && input.metadataSchoolId !== input.link.schoolId) {
    return { action: "ignore", reason: "School does not match the payment link." };
  }
  if (Math.abs(input.amountCedis - input.link.amount) > 0.001) {
    return { action: "ignore", reason: "Amount does not match the payment link." };
  }
  if (input.amountCedis > input.outstanding + 0.001) {
    return { action: "ignore", reason: "Amount is higher than the outstanding balance." };
  }
  return { action: "record", amount: input.amountCedis, method: "Paystack" };
}
