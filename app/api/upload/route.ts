import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { clientIp, isSameOrigin } from "@/lib/request-guard";
import { rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_BYTES + 512 * 1024; // multipart overhead
const ALLOWED = ["image/jpeg", "image/png", "image/webp", "image/gif"];

function looksLikeImage(buffer: Buffer, type: string) {
  if (type === "image/jpeg") return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (type === "image/png") {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (type === "image/gif") {
    return buffer.subarray(0, 4).toString("ascii") === "GIF8";
  }
  if (type === "image/webp") {
    return (
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

function extFor(type: string) {
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  if (type === "image/gif") return "gif";
  return "jpg";
}

function storageMode(): "local" | "catbox" | "disabled" {
  const configured = (process.env.UPLOAD_STORAGE || "").toLowerCase();
  if (configured === "disabled") return "disabled";
  if (configured === "catbox") return "catbox";
  if (configured === "local") return "local";
  return process.env.NODE_ENV === "production" ? "catbox" : "local";
}

/**
 * Zero-setup fallback: public anonymous image host.
 *
 * Retention limitation: Catbox has no public deletion API. Uploads remain
 * public at the returned URL until the host removes them. Set
 * UPLOAD_STORAGE=disabled (or provide a managed bucket) when permanent public
 * hosting is not acceptable. The UI warns visitors before upload.
 */
async function uploadToCatbox(buffer: Buffer, ext: string, type: string) {
  const fd = new FormData();
  fd.append("reqtype", "fileupload");
  const bytes = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength
  ) as ArrayBuffer;
  fd.append("fileToUpload", new Blob([bytes], { type }), `photo.${ext}`);

  const res = await fetch("https://catbox.moe/user/api.php", {
    method: "POST",
    body: fd,
    headers: {
      "User-Agent": "dev91-portfolio/1.0 (+https://dev91-portfolio.vercel.app)",
    },
    signal: AbortSignal.timeout(20_000),
  });

  const text = (await res.text()).trim();
  if (!res.ok || !/^https?:\/\//.test(text)) {
    throw new Error(`Image host rejected the upload (${res.status})`);
  }
  return text;
}

export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "Cross-site requests are not allowed." }, { status: 403 });
  }

  const limited = await rateLimit("upload", clientIp(req), 10, 60);
  if (!limited.allowed) {
    return NextResponse.json(
      { error: "Too many uploads. Wait a minute and try again." },
      { status: 429, headers: { "Retry-After": String(limited.retryAfter) } }
    );
  }

  const contentLength = Number(req.headers.get("content-length") || 0);
  if (contentLength > MAX_REQUEST_BYTES) {
    return NextResponse.json({ error: "Photo is too large (max 4 MB)." }, { status: 413 });
  }

  const mode = storageMode();
  if (mode === "disabled") {
    return NextResponse.json(
      { error: "Photo uploads are disabled on this deployment. You can still use the local tools." },
      { status: 503 }
    );
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "No photo uploaded. Send a multipart form with a file field." },
      { status: 400 }
    );
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No photo uploaded." }, { status: 400 });
  }
  if (!ALLOWED.includes(file.type)) {
    return NextResponse.json(
      { error: "Please use a JPG, PNG, WebP or GIF photo." },
      { status: 400 }
    );
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "Photo is too large (max 4 MB)." }, { status: 413 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!looksLikeImage(buffer, file.type)) {
    return NextResponse.json(
      { error: "That file does not look like a valid image." },
      { status: 400 }
    );
  }

  const ext = extFor(file.type);
  const id = randomUUID();

  try {
    if (mode === "local") {
      const dir = path.join(process.cwd(), "public", "uploads");
      await mkdir(dir, { recursive: true });
      const name = `${id}.${ext}`;
      await writeFile(path.join(dir, name), buffer, { mode: 0o644 });
      return NextResponse.json({ url: `/uploads/${name}`, storage: "local" });
    }

    const url = await uploadToCatbox(buffer, ext, file.type);
    return NextResponse.json({ url, storage: "catbox" });
  } catch (error) {
    console.error("upload failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Upload failed. Please try again." }, { status: 502 });
  }
}
