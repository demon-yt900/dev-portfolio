"use client";

import { useCallback, useRef, useState, type DragEvent } from "react";
import QRCode from "qrcode";
import styles from "@/app/qr/qr.module.css";

type Phase = "idle" | "working" | "done" | "error";

async function compressPhoto(file: File): Promise<Blob> {
  if (file.type === "image/gif") return file;

  const bitmap = await createImageBitmap(file);
  const MAX = 1600;
  const scale = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser can't process this photo.");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("Could not process this photo.")),
      "image/jpeg",
      0.86
    );
  });
}

export default function QrStudio() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [preview, setPreview] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [share, setShare] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [copied, setCopied] = useState(false);
  const [consent, setConsent] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = useCallback(() => {
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    setQr(null);
    setShare(null);
    setError(null);
    setCopied(false);
    setPhase("idle");
  }, [preview]);

  const handleFile = useCallback(async (file: File) => {
    if (!consent) {
      setError("Please confirm you understand the photo will be public before uploading.");
      setPhase("error");
      return;
    }
    if (!file.type.startsWith("image/")) {
      setError("Please choose an image file.");
      setPhase("error");
      return;
    }

    setError(null);
    setQr(null);
    setShare(null);
    setCopied(false);
    setPreview(URL.createObjectURL(file));
    setPhase("working");

    try {
      const compressed = await compressPhoto(file);
      const body = new FormData();
      body.append("file", compressed, "photo.jpg");

      const res = await fetch("/api/upload", { method: "POST", body });
      const data = (await res.json()) as { url?: string; error?: string };

      if (!res.ok || !data.url) {
        throw new Error(data.error || "Upload failed. Please try again.");
      }

      const absolute = data.url.startsWith("http")
        ? data.url
        : `${window.location.origin}${data.url}`;
      const link = `${window.location.origin}/view?src=${encodeURIComponent(absolute)}`;

      const dataUrl = await QRCode.toDataURL(link, {
        width: 1024,
        margin: 2,
        errorCorrectionLevel: "M",
        color: { dark: "#14110fff", light: "#fff7eaff" },
      });

      setQr(dataUrl);
      setShare(link);
      setPhase("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setPhase("error");
    }
  }, [consent]);

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDrag(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  }

  function download() {
    if (!qr) return;
    const a = document.createElement("a");
    a.href = qr;
    a.download = "dev-photo-qr.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function copyLink() {
    if (!share) return;
    try {
      await navigator.clipboard.writeText(share);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy your link:", share);
    }
  }

  return (
    <div className={styles.studio}>
      {/* ---------- upload ---------- */}
      <div className={`${styles.uploadCard} ${drag ? styles.isDrag : ""}`}>
        <div className={styles.cardLabel}>
          <span>1</span> Upload a photo
        </div>

        <div className={styles.privacyNotice}>
          <strong>Public photo · third-party host</strong>
          <p>
            Your compressed photo is uploaded to Catbox, a public image host. It
            stays reachable by anyone with the QR or link until the host removes
            it. There is no self-service delete. Never upload private, sensitive
            or identifying images.
          </p>
          <label className={styles.consent}>
            <input
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
            />
            <span>I understand this photo will be public and may remain online.</span>
          </label>
        </div>

        {!preview ? (
          <div
            className={styles.dropzone}
            role="button"
            tabIndex={0}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={onDrop}
          >
            <div className={styles.dropIcon} aria-hidden="true">
              🖼️
            </div>
            <strong>Drop a photo here</strong>
            <span>or click to browse · JPG, PNG, WebP</span>
            <span className={styles.choose}>Choose photo</span>
          </div>
        ) : (
          <div className={styles.previewWrap}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt="Your photo preview" className={styles.previewImg} />
            <button type="button" className={styles.changeBtn} onClick={reset}>
              Change photo
            </button>
          </div>
        )}

        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          hidden
          aria-label="Choose a photo to turn into a QR code"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            e.currentTarget.value = "";
          }}
        />
      </div>

      {/* ---------- result ---------- */}
      <div className={styles.resultCard}>
        <div className={styles.cardLabel}>
          <span>2</span> Get your QR
        </div>

        {phase === "done" && qr ? (
          <>
            <div className={styles.qrFrame}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="QR code linking to your photo" />
            </div>
            <div className={styles.actions}>
              <button type="button" className={styles.primaryBtn} onClick={download}>
                ⬇ Download QR
              </button>
              <button type="button" className={styles.ghostBtn} onClick={copyLink}>
                {copied ? "Copied ✓" : "Copy link"}
              </button>
            </div>
            {share && (
              <a className={styles.viewLink} href={share} target="_blank" rel="noreferrer">
                Preview the shared page ↗
              </a>
            )}
          </>
        ) : phase === "working" ? (
          <div className={styles.placeholder}>
            <div className={styles.spinner} aria-hidden="true" />
            <strong>Making your QR…</strong>
            <span>Uploading photo &amp; generating the code</span>
          </div>
        ) : phase === "error" ? (
          <div className={styles.placeholder}>
            <div className={styles.errorIcon} aria-hidden="true">
              ⚠️
            </div>
            <strong>Oops!</strong>
            <span>{error}</span>
            <button
              type="button"
              className={styles.ghostBtn}
              onClick={() => inputRef.current?.click()}
            >
              Try another photo
            </button>
          </div>
        ) : (
          <div className={styles.placeholder}>
            <div className={styles.qrGhost} aria-hidden="true">
              ▦
            </div>
            <strong>Your QR appears here</strong>
            <span>Upload a photo to get started</span>
          </div>
        )}
      </div>
    </div>
  );
}
