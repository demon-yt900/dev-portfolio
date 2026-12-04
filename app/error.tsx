"use client";

import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Ecosystem error boundary:", error);
  }, [error]);

  return (
    <main className="eco-state">
      <span className="eco-state-code">Something broke</span>
      <h1>This page hit an unexpected error.</h1>
      <p>
        The rest of the ecosystem should still work. Try again, or head back to
        a stable route. The error was logged in this browser only.
      </p>
      <div className="eco-state-actions">
        <button type="button" className="eco-btn eco-btn-primary" onClick={reset}>
          Try again
        </button>
        <a href="/ecosystem" className="eco-btn">Ecosystem home</a>
        <a href="/" className="eco-btn eco-btn-ghost">Portfolio</a>
      </div>
      {error.digest && <code style={{ fontSize: "0.65rem", opacity: 0.6 }}>digest: {error.digest}</code>}
    </main>
  );
}
