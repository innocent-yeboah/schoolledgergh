import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Privacy policy · SchoolLedger GH",
  description: "How SchoolLedger GH, operated by ApexStack Systems in Accra, handles school fee records.",
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" otherHref="/terms" otherLabel="Terms of service">
      <LegalSection title="Who we are">
        <p>
          SchoolLedger GH is a school fee ledger for Ghanaian private schools. It is operated by ApexStack Systems in Accra, Ghana.
          This page explains what the service stores and how that information is used.
        </p>
      </LegalSection>
      <LegalSection title="What the ledger stores">
        <p>A school account can store:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>The school profile: name, administrator, phone, email, address, term, and academic year.</li>
          <li>Student fee records: name, class, parent or guardian name, phone, and email.</li>
          <li>Payments: amount, method, date, transaction reference, and any note the bursar enters.</li>
          <li>Feeding marks and a log of WhatsApp, SMS, and email messages the school opens or sends.</li>
          <li>A hashed parent fee-page link for a student, plus the school MoMo number the bursar chooses to show parents.</li>
        </ul>
        <p>
          These records belong to the school that entered them. SchoolLedger GH does not sell school fee records, parent contacts, or payment history, and it does not share them with advertisers or data brokers.
        </p>
      </LegalSection>
      <LegalSection title="Why the records are kept">
        <p>
          The school uses the ledger to record fees, see who has paid, and follow up with parents. A payment is not deleted when it is voided, and a student with payment history is archived rather than removed, so the school can still audit the term.
        </p>
      </LegalSection>
      <LegalSection title="Who can see a school’s records">
        <p>
          The signed-in school account can see only that school. ApexStack Systems platform administrators can see school summaries needed to support the service. Other schools cannot read another school’s students or payments.
        </p>
        <p>
          A parent who has a private fee-page link can see that one student’s name, class, term fees, recorded payments, and receipts. The page does not show parent phone numbers, other students, or voided payments. The school can revoke or replace the link.
        </p>
        <p>
          When the school sends an SMS or creates a Paystack mobile-money link, the details needed for that message or checkout go to that provider. Hosting, sign-in, and the database run on Vercel and Supabase. Error reports go to Sentry and are configured not to collect names, phone numbers, or email addresses.
        </p>
      </LegalSection>
      <LegalSection title="How long records stay">
        <p>
          Records stay while the school uses SchoolLedger GH. The school should keep its own copies of receipts. To ask about access, correction, or deletion of a school’s records, contact ApexStack Systems in Accra through the support details on the sign-in page.
        </p>
      </LegalSection>
      <LegalSection title="Shared computers">
        <p>
          The app can keep a copy of the ledger on the device so a bursar can still see the last loaded school while offline. That copy is cleared when the user signs out, when the session ends, and before a different school account is loaded.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
