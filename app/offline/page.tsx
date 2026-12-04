import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Offline — DEV Ecosystem",
  description: "This page is not available offline yet.",
};

export default function OfflinePage() {
  return (
    <main className="eco-state">
      <span className="eco-state-code">OFFLINE</span>
      <h1>No connection. The local tools still work.</h1>
      <p>
        This page was not cached. Tools, the binary studio, the playground and
        settings run entirely in the browser, so they keep working without a
        network. Pages you have already visited may also open from the cache.
      </p>
      <div className="eco-state-actions">
        <Link href="/tools" className="eco-btn eco-btn-primary">Open tools</Link>
        <Link href="/studio" className="eco-btn">Open binary studio</Link>
        <Link href="/" className="eco-btn eco-btn-ghost">Try home again</Link>
      </div>
    </main>
  );
}
