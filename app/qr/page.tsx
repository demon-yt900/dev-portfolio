import type { Metadata } from "next";
import Link from "next/link";
import QrStudio from "@/components/QrStudio";
import styles from "./qr.module.css";

export const metadata: Metadata = {
  title: "QR Studio — Dev",
  description:
    "Upload a photo and get a scannable QR code instantly. Download it, share it, and anyone who scans it sees your photo.",
};

export default function QrPage() {
  return (
    <main className={styles.page}>
      <div className={styles.wrap}>
        <header className={styles.topbar}>
          <Link href="/" className={styles.logo} aria-label="Dev — home">
            dev<span>.</span>
          </Link>
          <Link href="/" className={styles.back}>
            ← Back to portfolio
          </Link>
        </header>

        <section className={styles.hero}>
          <span className={styles.eyebrow}>✦ QR Studio</span>
          <h1>
            Photo → QR, <mark>instantly</mark>.
          </h1>
          <p>
            Upload any photo and get a scannable QR in seconds. Download it,
            send it to anyone — scan karo, photo dekho. No app needed.
          </p>
        </section>

        <QrStudio />

        <div className={styles.steps}>
          <div className={styles.step}>
            <b>1. Upload</b>
            <span>Choose or drop any photo from your phone.</span>
          </div>
          <div className={styles.step}>
            <b>2. Get QR</b>
            <span>We compress it, host it and build your QR.</span>
          </div>
          <div className={styles.step}>
            <b>3. Share</b>
            <span>Download the QR and send it anywhere.</span>
          </div>
        </div>

        <p className={styles.note}>
          🔒 Photos are public — anyone with the QR or link can view them. They are
          stored on Catbox, a third-party public host, and stay online until the
          host removes them; there is no self-service delete. Don&apos;t upload
          anything private. To request removal, email{" "}
          <a href="mailto:devdeveloper349@gmail.com?subject=QR%20photo%20removal">
            devdeveloper349@gmail.com
          </a>{" "}
          with the link. Photos are auto-compressed before upload.
        </p>

        <footer className={styles.footer}>
          Made by <Link href="/">dev.</Link> · Always dream beyond your means ✦
        </footer>
      </div>
    </main>
  );
}
