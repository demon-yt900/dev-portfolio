import type { Metadata } from "next";
import Link from "next/link";
import LegalPageShell from "@/components/legal/LegalPageShell";

export const metadata: Metadata = {
  title: "Terms & Conditions — BYO AI",
  description:
    "Terms and Conditions governing the use of BYO AI (Bring Your Own AI) workspace, developer API tokens, and hosting services.",
};

export default function TermsPage() {
  return (
    <LegalPageShell
      badge="Legal"
      title="Terms & Conditions"
      subtitle="Rules, responsibilities, and service terms for using BYO AI (https://dev91-byoai.vercel.app)."
      isDraft
    >
      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">1. Service Description</h2>
        <p>
          BYO AI (Bring Your Own AI) provides an AI conversation assistant,
          bring-your-own-key (BYOK) developer workspace tools, scoped API tokens, and
          website hosting/deployment workflows. Certain modules may be gated by
          feature flags or offered in preview/beta status.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          2. User Account Responsibilities
        </h2>
        <p>
          You are responsible for maintaining the security of your Google-authenticated
          session, your BYO AI <code className="font-mono text-xs">byo_</code> API
          tokens, and any third-party credentials (such as AI provider or external
          hosting tokens) you connect to BYO AI. You must provide accurate account
          information and notify us promptly if you suspect unauthorized access.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          3. Acceptable Use Policy
        </h2>
        <p>You agree not to use BYO AI to:</p>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            Attempt prompt injection, unauthorized access, SSRF/network probing,
            sandbox escape, or abuse of shared infrastructure.
          </li>
          <li>
            Host or distribute malware, phishing sites, unlawful content, or
            copyright-infringing material.
          </li>
          <li>
            Bypass fair-use rate limits, daily quotas, or storage/bandwidth caps.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          4. API Key &amp; Credential Security
        </h2>
        <p>
          BYO AI stores user-generated API tokens using one-way SHA-256 hashes and
          encrypts connected provider credentials using AES-256-GCM. However, you
          are solely responsible for keeping plaintext tokens confidential in your own
          applications and revoking compromised tokens immediately from the{" "}
          <Link href="/developers" className="text-orange-600 underline">
            Developer Dashboard
          </Link>
          .
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          5. AI-Generated Output Limitations
        </h2>
        <p>
          AI outputs, generated code, and automated diagnostics may contain inaccuracies
          or security issues. You must review, test, and approve all generated code
          and deployments before publishing to production.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          6. Usage Limits &amp; Service Availability
        </h2>
        <p>
          Free-tier services are subject to daily question limits, API token rate
          limits, and hosting fair-use quotas. We may throttle, suspend, or modify
          limits to protect platform stability and prevent abuse.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          7. Subscription &amp; Payment Terms
        </h2>
        <p>
          Paid plans, custom domain registrations, and metered add-ons are not
          currently active. When enabled, all fees, taxes, and renewal terms will be
          displayed before checkout, and payments will be processed through an
          authorized payment gateway such as Razorpay.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          8. Account Suspension &amp; Termination
        </h2>
        <p>
          We reserve the right to suspend or terminate accounts, workspaces,
          deployments, or API tokens that violate these Terms, pose a security risk,
          or exceed abuse thresholds.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">9. Intellectual Property</h2>
        <p>
          You retain ownership of the code, websites, and content you create or upload
          to BYO AI. The BYO AI platform, branding, and underlying software remain the
          intellectual property of the BYO AI project owner.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          10. Limitation of Liability
        </h2>
        <p>
          To the maximum extent permitted by applicable law, BYO AI is provided on an
          &ldquo;as-is&rdquo; and &ldquo;as-available&rdquo; basis without warranties of any
          kind. BYO AI shall not be liable for indirect, incidental, or consequential
          damages, including data loss, downtime, or third-party provider outages.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          11. Contact &amp; Grievance Information
        </h2>
        <p>
          For legal, abuse, or grievance inquiries, email{" "}
          <a
            href="mailto:devdeveloper349@gmail.com"
            className="font-semibold text-orange-600 underline"
          >
            devdeveloper349@gmail.com
          </a>{" "}
          or visit our{" "}
          <Link href="/contact" className="font-semibold text-orange-600 underline">
            Contact page
          </Link>
          .
        </p>
      </section>
    </LegalPageShell>
  );
}
