import type { Metadata } from "next";
import Link from "next/link";
import LegalPageShell from "@/components/legal/LegalPageShell";

export const metadata: Metadata = {
  title: "Privacy Policy — BYO AI",
  description:
    "How BYO AI collects, encrypts, processes, and protects your account data, API keys, workspaces, and payment information.",
};

export default function PrivacyPage() {
  return (
    <LegalPageShell
      badge="Privacy"
      title="Privacy Policy"
      subtitle="How BYO AI handles account data, BYOK credentials, workspaces, usage logs, and third-party payment processing."
      isDraft
    >
      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          1. Account &amp; Profile Information
        </h2>
        <p>
          When you sign in with Google OAuth, BYO AI receives your Google account
          identifier (<code className="font-mono text-xs">sub</code>), name, email
          address, and profile picture URL to authenticate your session and bind
          quotas, workspaces, and API tokens to your account. Anonymous visitors are
          assigned a signed HTTP-only visitor cookie for rate limiting and daily quota
          enforcement.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          2. User-Provided API Keys &amp; Credentials
        </h2>
        <p>
          Third-party API keys and hosting provider tokens you connect are encrypted
          server-side using AES-256-GCM authenticated encryption bound to your user
          ID. BYO AI API tokens (<code className="font-mono text-xs">byo_</code>) are
          stored only as one-way SHA-256 hashes; plaintext tokens are shown once at
          creation and are never logged or retrievable afterward.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          3. Project, Workspace &amp; AI Content
        </h2>
        <p>
          Prompts you submit to the AI assistant are sent to the configured AI model
          provider to generate responses. Development workspace files, snapshots, and
          deployment logs are scoped strictly to your authenticated user ID.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          4. Usage Logs &amp; Security Analytics
        </h2>
        <p>
          We record operational metadata such as request counts, rate-limit events,
          HMAC-hashed client IP addresses for abuse prevention, and security audit
          events. Secrets and tokens are automatically redacted from logs.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          5. Payment-Related Information
        </h2>
        <p>
          <strong>BYO AI does NOT store your credit/debit card numbers, CVV, netbanking
          passwords, or UPI PINs.</strong> When paid features are enabled, payments
          will be processed securely by Razorpay (our planned payment gateway). BYO AI
          only stores payment verification metadata such as order IDs, payment IDs,
          amount, currency, and payment status.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          6. Third-Party Service Providers
        </h2>
        <p>
          Depending on the features you use, data may be processed by: Vercel
          (application hosting), Upstash Redis (rate limiting and quota state),
          Google (OAuth authentication and Gemini AI APIs), user-selected AI or
          hosting providers (OpenAI, Anthropic, DeepSeek, Cloudflare), and Razorpay
          (future payment processing).
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">
          7. Data Retention, Security &amp; Your Rights
        </h2>
        <p>
          We retain data only as long as necessary to provide the service, enforce
          security, or comply with legal obligations. You may revoke API tokens,
          disconnect external providers, delete workspaces/projects, or request
          account data deletion by contacting{" "}
          <a
            href="mailto:devdeveloper349@gmail.com"
            className="font-semibold text-orange-600 underline"
          >
            devdeveloper349@gmail.com
          </a>
          .
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900">8. Contact Details</h2>
        <p>
          For privacy questions, visit our{" "}
          <Link href="/contact" className="font-semibold text-orange-600 underline">
            Contact page
          </Link>{" "}
          or email{" "}
          <a
            href="mailto:devdeveloper349@gmail.com"
            className="font-semibold text-orange-600 underline"
          >
            devdeveloper349@gmail.com
          </a>
          .
        </p>
      </section>
    </LegalPageShell>
  );
}
