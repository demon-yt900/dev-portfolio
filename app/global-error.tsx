"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Global error boundary:", error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeContent: "center",
          gap: 14,
          padding: "32px 6vw",
          background: "#fff7ea",
          color: "#14110f",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <span style={{ fontFamily: "monospace", fontSize: 12, letterSpacing: "0.2em", color: "#ff6b1a" }}>
          APPLICATION ERROR
        </span>
        <h1 style={{ maxWidth: "20ch", margin: 0, fontSize: "clamp(2rem, 6vw, 3.5rem)", lineHeight: 1 }}>
          The app could not load.
        </h1>
        <p style={{ maxWidth: "56ch", margin: 0, color: "#6b635a", lineHeight: 1.6 }}>
          A root-level error stopped rendering. Reloading usually fixes it. If it
          keeps happening, the deployment may be misconfigured.
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={reset}
            style={{
              padding: "10px 16px",
              border: "1px solid #ff6b1a",
              borderRadius: 999,
              background: "#ff6b1a",
              color: "#fff",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Reload
          </button>
          <a
            href="/"
            style={{
              padding: "10px 16px",
              border: "1px solid rgba(20,17,15,0.2)",
              borderRadius: 999,
              color: "#14110f",
              textDecoration: "none",
              fontWeight: 700,
            }}
          >
            Go home
          </a>
        </div>
      </body>
    </html>
  );
}
