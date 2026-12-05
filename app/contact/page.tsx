import type { Metadata } from "next";
import Link from "next/link";
import LegalPageShell from "@/components/legal/LegalPageShell";

export const metadata: Metadata = {
  title: "Contact Us — BYO AI",
  description:
    "Official support, security, privacy, and compliance contact information for BYO AI (Bring Your Own AI).",
};

export default function ContactPage() {
  return (
    <LegalPageShell
      badge="Contact & Support"
      title="Contact BYO AI"
      subtitle="Reach out for platform support, API & hosting questions, privacy requests, abuse reports, or compliance inquiries."
      isDraft
    >
      <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="rounded-2xl border-2 border-orange-200 bg-orange-50/40 p-6 space-y-3">
          <h2 className="text-lg font-bold text-slate-900">
            Official Support Email
          </h2>
          <p className="text-sm text-slate-700">
            For account help, developer API questions, hosting issues, privacy
            requests, or abuse/grievance reports:
          </p>
          <p>
            <a
              href="mailto:devdeveloper349@gmail.com"
              className="inline-flex items-center rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-600 transition"
            >
              devdeveloper349@gmail.com
            </a>
          </p>
          <p className="text-xs text-slate-500">
            Please include your registered Google account email and a brief
            description of your request (never share your plaintext{" "}
            <code className="font-mono">byo_</code> tokens or third-party API keys).
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
          <h2 className="text-lg font-bold text-slate-900">
            Platform &amp; Service Details
          </h2>
          <dl className="space-y-2 text-sm text-slate-700">
            <div>
              <dt className="font-semibold text-slate-900">Brand Name</dt>
              <dd>BYO AI (Bring Your Own AI)</dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-900">Website</dt>
              <dd>
                <a
                  href="https://dev91-byoai.vercel.app"
                  target="_blank"
                  rel="noreferrer"
                  className="text-orange-600 underline"
                >
                  https://dev91-byoai.vercel.app
                </a>
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-900">Services Offered</dt>
              <dd>
                AI conversation assistant, BYOK developer workspace, scoped API
                tokens, and website hosting/deployment workflows.
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="rounded-2xl border border-amber-200 bg-amber-50/50 p-6 space-y-2">
        <h2 className="text-base font-bold text-slate-900">
          Pending Business &amp; Statutory Details
        </h2>
        <p className="text-sm text-slate-700">
          Registered business/legal entity name, physical correspondence address,
          support phone number, and tax/GSTIN details (if applicable) are pending
          final business confirmation before live payment gateway activation.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">Related Policies</h2>
        <ul className="flex flex-wrap gap-4 text-sm font-semibold text-orange-600">
          <li>
            <Link href="/pricing" className="underline">
              Pricing &amp; Plans
            </Link>
          </li>
          <li>
            <Link href="/terms" className="underline">
              Terms &amp; Conditions
            </Link>
          </li>
          <li>
            <Link href="/privacy" className="underline">
              Privacy Policy
            </Link>
          </li>
          <li>
            <Link href="/refund" className="underline">
              Refund &amp; Cancellation Policy
            </Link>
          </li>
        </ul>
      </section>
    </LegalPageShell>
  );
}
