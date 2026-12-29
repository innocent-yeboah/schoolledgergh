import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Terms of service · SchoolLedger GH",
  description: "Terms for schools using SchoolLedger GH, operated by ApexStack Systems in Accra.",
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms of service" otherHref="/privacy" otherLabel="Privacy policy">
      <LegalSection title="The service">
        <p>
          SchoolLedger GH is operated by ApexStack Systems in Accra, Ghana. It is a fee ledger for a Ghanaian private school: students, term fees, payments, and parent follow-up. One login keeps one school.
        </p>
      </LegalSection>
      <LegalSection title="Price">
        <p>
          SchoolLedger GH is priced at GHS 2,500–6,000 per term, depending on school size. Pilot terms are arranged through ApexStack Systems. The app does not charge parents. Fees collected from parents are the school’s own cash, mobile money, and bank payments.
        </p>
      </LegalSection>
      <LegalSection title="The school’s records">
        <p>
          The school is responsible for the accuracy of the students, fees, and payments it enters, and for having a lawful basis to keep parent and student contact details for fee collection.
        </p>
        <p>
          A recorded payment is corrected by voiding it with a reason. The original row stays on the ledger and stops counting toward the balance. A student who has payment history cannot be deleted. The school archives that student so the term totals and the audit history stay intact.
        </p>
      </LegalSection>
      <LegalSection title="Reminders and checkouts">
        <p>
          The bursar can send fee reminders by WhatsApp and SMS, and can send a parent a private fee-page link. SchoolLedger GH does not promise unattended, scheduled SMS. A Paystack link, when that checkout is enabled and the school has a verified payout account, is an extra way for a parent to pay. Those payments settle to the school’s Paystack subaccount. When Paystack is not configured, or the school has not confirmed a payout account, the fee page shows the school’s MoMo and cash instructions and a payment reference. ApexStack Systems is not the school’s bank and does not hold parent fees.
        </p>
      </LegalSection>
      <LegalSection title="Acceptable use">
        <p>
          Use the service for the school’s own fee records. Do not try to read another school’s data, and do not use the message tools to send unlawful or unrelated content.
        </p>
      </LegalSection>
      <LegalSection title="Availability">
        <p>
          The ledger is a record of what the school enters. Keep copies of receipts the school needs. These terms are governed by the laws of Ghana. Questions go to ApexStack Systems in Accra through the support details on the sign-in page.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
