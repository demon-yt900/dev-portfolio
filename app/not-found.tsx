import Link from "next/link";

export default function NotFound() {
  return (
    <main className="eco-state">
      <span className="eco-state-code">404</span>
      <h1>This route drifted out of orbit.</h1>
      <p>
        The page you asked for does not exist in this ecosystem. It may have
        moved, or the link may have a typo.
      </p>
      <div className="eco-state-actions">
        <Link href="/ecosystem" className="eco-btn eco-btn-primary">Back to the ecosystem</Link>
        <Link href="/" className="eco-btn">Portfolio home</Link>
        <Link href="/tools" className="eco-btn eco-btn-ghost">Developer tools</Link>
      </div>
    </main>
  );
}
