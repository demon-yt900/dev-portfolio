import type { Metadata } from "next";
import Link from "next/link";
import LegalPageShell from "@/components/legal/LegalPageShell";

export const metadata: Metadata = {
  title: "Refund & Cancellation Policy — BYO AI",
  description:
    "Refund and cancellation policy for BYO AI free-tier services and upcoming paid hosting, custom domain, and API usage plans.",
};

export default function RefundPage() {
  return (
    <LegalPageShell
      badge="Refund & Cancellation"
      title="Refund & Cancellation Policy"
      subtitle="Transparent terms for cancellations, upcoming paid services, custom domain registrations, and billing support."
      isDraft
    >
      <section className="rounded-2xl border border-orange-200 bg-orange-50/50 p-5 space-y-2">
        <h2 className="text-base font-bold text-slate-900">
          Current Billing Status
        </h2>
        <p className="text-sm text-slate-700">
          BYO AI currently operates on a <strong>Free Tier (₹0/month)</strong>. Paid
          subscriptions, custom domain purchases, and metered API billing are{" "}
          <strong>not yet active</strong>, and no payments are being collected at this
          time.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          1. Free Tier &amp; Self-Service Cancellation
        </h2>
        <p>
          You may stop using BYO AI at any time without charge. You can revoke{" "}
          <code className="font-mono text-xs">byo_</code> API tokens from the{" "}
          <Link href="/developers" className="text-orange-600 underline">
            Developer Dashboard
          </Link>
          , disconnect third-party provider keys, or delete workspaces and hosted
          projects directly from your account.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          2. Future Paid Hosting Subscriptions
        </h2>
        <p>
          When paid hosting plans are introduced, you will be able to cancel
          auto-renewal before the next billing cycle from your account settings.
          Specific refund eligibility windows and processing timelines for paid
          subscriptions will be finalized and published here prior to enabling live
          checkout.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          3. Custom Domain Registrations &amp; Renewals
        </h2>
        <p>
          Custom domain registrations and renewals involve third-party domain
          registrars. Once a domain name is successfully registered or renewed with
          a registrar, registrar fees are generally non-refundable. If a domain
          registration fails due to a technical error after payment capture, we will
          review and resolve the issue via support.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          4. Duplicate Charges &amp; Billing Errors
        </h2>
        <p>
          If live payments are enabled in the future and you experience an accidental
          duplicate charge, failed provisioning after payment, or unauthorized
          transaction, please contact us promptly with your transaction or order
          reference so we can investigate and coordinate with the payment gateway
          (Razorpay).
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          5. Pending Business Confirmation
        </h2>
        <p>
          Exact refund processing timelines (for example, standard gateway
          settlement windows) and statutory tax/invoice details will be confirmed
          before live payment processing is activated.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          6. How to Request Support
        </h2>
        <p>
          For any cancellation or billing questions, email{" "}
          <a
            href="mailto:devdeveloper349@gmail.com"
            className="font-semibold text-orange-600 underline"
          >
            devdeveloper349@gmail.com
          </a>{" "}
          with your registered account email and relevant details, or visit our{" "}
          <Link href="/contact" className="font-semibold text-orange-600 underline">
            Contact page
          </Link>
          .
        </p>
      </section>
    </LegalPageShell>
  );
}
