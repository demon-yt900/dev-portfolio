import type { Metadata } from "next";
import Link from "next/link";
import LegalPageShell from "@/components/legal/LegalPageShell";

export const metadata: Metadata = {
  title: "Pricing & Plans — BYO AI",
  description:
    "Explore BYO AI free tier limits, bring-your-own-key developer tools, hosting quotas, and upcoming custom domain and paid plans.",
};

export default function PricingPage() {
  return (
    <LegalPageShell
      badge="Pricing & Plans"
      title="BYO AI Pricing & Service Structure"
      subtitle="Transparent free-tier fair-use limits today, with upcoming paid upgrades for custom domains, expanded hosting, and API usage."
      isDraft
    >
      <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {/* Free Tier */}
        <div className="rounded-2xl border-2 border-orange-300 bg-orange-50/40 p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold text-slate-900">Free Tier</h2>
            <span className="rounded-full bg-orange-500 px-3 py-1 text-xs font-bold text-white">
              Active (Fair-Use)
            </span>
          </div>
          <p className="mt-2 text-3xl font-extrabold text-slate-900">
            ₹0 <span className="text-sm font-normal text-slate-500">/ month</span>
          </p>
          <p className="mt-2 text-xs text-slate-600">
            Designed for individual developers, students, and portfolio exploration.
          </p>
          <ul className="mt-4 space-y-2 text-sm text-slate-700">
            <li>• <strong>BYO AI Assistant:</strong> 50 questions/day (signed-in) or 5/day (anonymous)</li>
            <li>• <strong>Developer API Tokens:</strong> Up to 25 scoped <code className="font-mono text-xs">byo_</code> tokens (60 req/min default)</li>
            <li>• <strong>BYO AI Subdomain:</strong> Free <code className="font-mono text-xs">*.byoai.com</code> subdomain (when Hosting Engine is enabled)</li>
            <li>• <strong>Basic Hosting Quota:</strong> Up to 3 websites, 100 MB storage, 5 GB/month bandwidth, 30 build min/month, 15 deployments/day</li>
            <li>• <strong>Bring Your Own Keys / Hosting:</strong> Connect your own AI provider keys or external Vercel/Cloudflare accounts</li>
          </ul>
        </div>

        {/* Upcoming Paid Services */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold text-slate-900">
              Pro, Domains &amp; Usage Add-Ons
            </h2>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
              Upcoming (Not Yet Active)
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            Pricing To Be Announced
          </p>
          <p className="mt-2 text-xs text-slate-600">
            Final INR/USD pricing is not yet activated. No paid plans are currently billed.
          </p>
          <ul className="mt-4 space-y-2 text-sm text-slate-700">
            <li>• <strong>Custom Domains:</strong> Annual domain registration &amp; renewal (registrar wholesale cost + applicable fees + BYO AI service margin)</li>
            <li>• <strong>Pro Hosting Tier:</strong> Higher website count, expanded storage, monthly bandwidth, and build minutes</li>
            <li>• <strong>API Usage-Based Billing:</strong> Optional metered credits for high-volume external API usage</li>
            <li>• <strong>Payment Processing:</strong> Planned via Razorpay (UPI, cards, netbanking) once live billing is enabled</li>
          </ul>
        </div>
      </section>

      <section className="rounded-2xl border border-orange-100 bg-white p-6 space-y-3">
        <h2 className="text-lg font-bold text-slate-900">
          Taxes, Billing &amp; Renewal Policy
        </h2>
        <p>
          <strong>Pre-Checkout Transparency:</strong> Any applicable taxes (such as GST),
          domain registrar charges, and platform fees will be itemized and displayed
          clearly on the checkout summary before you authorize any payment.
        </p>
        <p>
          <strong>Subscriptions &amp; Renewals:</strong> When paid hosting subscriptions
          or annual domain renewals are introduced, billing cycles, renewal dates, and
          cancellation options will be shown in your account dashboard prior to renewal.
          No recurring charge is activated without explicit user consent.
        </p>
        <p className="text-xs text-slate-500">
          Questions about upcoming plans? See our{" "}
          <Link href="/refund" className="font-semibold text-orange-600 underline">
            Refund &amp; Cancellation Policy
          </Link>{" "}
          or{" "}
          <Link href="/contact" className="font-semibold text-orange-600 underline">
            Contact Us
          </Link>
          .
        </p>
      </section>
    </LegalPageShell>
  );
}
