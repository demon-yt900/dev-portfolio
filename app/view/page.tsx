import type { Metadata } from "next";
import Link from "next/link";
import styles from "./view.module.css";

export const metadata: Metadata = {
  title: "Shared photo — Dev",
  robots: { index: false, follow: false },
};

function safeSrc(src?: string | string[]): string | null {
  if (!src || Array.isArray(src)) return null;

  // local development uploads
  if (src.startsWith("/uploads/")) {
    return /^\/uploads\/[a-zA-Z0-9-]+\.(jpg|jpeg|png|webp|gif)$/.test(src)
      ? src
      : null;
  }

  try {
    const url = new URL(src);
    if (url.protocol !== "https:") return null;
    const host = url.hostname;
    if (
      host.endsWith(".public.blob.vercel-storage.com") ||
      host === "files.catbox.moe"
    ) {
      return url.toString();
    }
  } catch {
    /* invalid URL */
  }

  return null;
}

export default async function ViewPage({
  searchParams,
}: {
  searchParams: Promise<{ src?: string | string[] }>;
}) {
  const { src } = await searchParams;
  const photo = safeSrc(src);

  return (
    <main className={styles.page}>
      <header className={styles.topbar}>
        <Link href="/" className={styles.logo} aria-label="Dev — home">
          dev<span>.</span>
        </Link>
        <Link href="/qr" className={styles.cta}>
          Create your own QR ↗
        </Link>
      </header>

      <div className={styles.main}>
        {photo ? (
          <div className={styles.card}>
            <div className={styles.imgWrap}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo} alt="Photo shared via QR" className={styles.img} />
            </div>
            <div className={styles.meta}>
              <div>
                <strong>Shared via QR ✦</strong>
                <span>Made with dev&apos;s QR Studio</span>
              </div>
              <div className={styles.actions}>
                <a
                  className={styles.primaryBtn}
                  href={photo}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open full photo ↗
                </a>
                <Link className={styles.ghostBtn} href="/qr">
                  Make your own
                </Link>
              </div>
            </div>
            <p className={styles.retention}>
              This photo is hosted publicly by a third party and may remain
              online. To request removal, email{" "}
              <a href="mailto:devdeveloper349@gmail.com?subject=QR%20photo%20removal">
                devdeveloper349@gmail.com
              </a>{" "}
              with this link.
            </p>
          </div>
        ) : (
          <div className={styles.empty}>
            <div className={styles.emptyIcon} aria-hidden="true">
              🧐
            </div>
            <h1>This link looks broken</h1>
            <p>
              The photo link is missing or invalid. Ask the sender for a fresh
              QR, or create your own.
            </p>
            <Link className={styles.primaryBtn} href="/qr">
              Go to QR Studio
            </Link>
          </div>
        )}
      </div>

      <footer className={styles.footer}>
        <Link href="/">dev.</Link> · Always dream beyond your means ✦
      </footer>
    </main>
  );
}
