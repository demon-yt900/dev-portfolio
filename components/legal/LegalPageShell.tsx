import Link from "next/link";
import React from "react";

type LegalPageShellProps = {
  badge: string;
  title: string;
  subtitle: string;
  lastUpdated?: string;
  isDraft?: boolean;
  children: React.ReactNode;
};

export default function LegalPageShell({
  badge,
  title,
  subtitle,
  lastUpdated = "December 5, 2026",
  isDraft = false,
  children,
}: LegalPageShellProps) {
  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      {/* Top Navigation */}
      <header className="border-b border-orange-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-lg font-bold tracking-tight text-slate-900"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-orange-500 text-xs font-extrabold text-white">
              B
            </span>
            <span>BYO AI</span>
          </Link>
          <nav
            aria-label="Primary navigation"
            className="flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-600 sm:text-sm"
          >
            <Link href="/ai" className="hover:text-orange-600 transition">
              AI Chat
            </Link>
            <Link href="/hosting" className="hover:text-orange-600 transition">
              Hosting
            </Link>
            <Link href="/developers" className="hover:text-orange-600 transition">
              Developers
            </Link>
            <Link href="/pricing" className="hover:text-orange-600 transition">
              Pricing
            </Link>
            <Link href="/contact" className="hover:text-orange-600 transition">
              Contact
            </Link>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6">
        <div className="mb-8 border-b border-orange-100 pb-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-700">
              {badge}
            </span>
            {isDraft ? (
              <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
                Draft Policy — Subject to Final Business Confirmation
              </span>
            ) : null}
          </div>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            {title}
          </h1>
          <p className="mt-2 text-sm text-slate-600 sm:text-base">{subtitle}</p>
          <p className="mt-2 text-xs text-slate-400">
            Last updated: {lastUpdated} • Website: https://dev91-byoai.vercel.app
          </p>
        </div>

        <article className="space-y-8 text-sm leading-relaxed text-slate-700 sm:text-base">
          {children}
        </article>
      </main>

      {/* Footer */}
      <footer className="border-t border-orange-100 bg-orange-50/40">
        <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="text-xs text-slate-600">
            <strong className="text-slate-900">BYO AI (Bring Your Own AI)</strong>{" "}
            — AI Workspace, Hosting &amp; Developer Platform
          </div>
          <nav
            aria-label="Legal and compliance links"
            className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-600"
          >
            <Link href="/pricing" className="hover:text-orange-600">
              Pricing
            </Link>
            <Link href="/terms" className="hover:text-orange-600">
              Terms &amp; Conditions
            </Link>
            <Link href="/privacy" className="hover:text-orange-600">
              Privacy Policy
            </Link>
            <Link href="/refund" className="hover:text-orange-600">
              Refund &amp; Cancellation
            </Link>
            <Link href="/contact" className="hover:text-orange-600">
              Contact
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
