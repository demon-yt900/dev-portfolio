"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const FONT_STACK =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';
const OUTPUT_W = 1400; // physical canvas width — keeps glyphs crisp
const GLYPH_RATIO = 0.62; // monospace glyph width ≈ 0.62 × font-size
const LINE_HEIGHT = 1.06;
const MAX_BYTES = 15 * 1024 * 1024;

/* 4×4 Bayer ordered-dither matrix, normalised to roughly −0.5 … 0.5 */
const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
].map((row) => row.map((v) => (v + 0.5) / 16 - 0.5));

const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
  <rect width="600" height="600" fill="#ffffff"/>
  <circle cx="300" cy="300" r="205" fill="none" stroke="#111111" stroke-width="20"/>
  <rect x="178" y="232" width="92" height="112" rx="22" fill="#111111"/>
  <rect x="330" y="232" width="92" height="112" rx="22" fill="#111111"/>
  <path d="M206 416 q94 66 188 0" stroke="#111111" stroke-width="18" fill="none" stroke-linecap="round"/>
  <line x1="300" y1="95" x2="300" y2="150" stroke="#111111" stroke-width="16"/>
  <circle cx="300" cy="80" r="24" fill="#111111"/>
</svg>`;
const SAMPLE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SAMPLE_SVG)}`;

type Grid = {
  cols: number;
  rows: number;
  /** Normalised brightness, 0 = black … 1 = white (after auto-levels). */
  val: Float32Array;
  cellW: number;
  cellH: number;
  font: number;
};

type Opts = { contrast: number; threshold: number; invert: boolean };
type Status = "idle" | "loading" | "animating" | "done" | "error";

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

/**
 * Downsample the photo to one luminance sample per glyph cell and stretch the
 * tonal range so both dark and bright photographs keep detail.
 */
function computeGrid(img: HTMLImageElement, cols: number): Grid {
  const ratio = (img.naturalHeight || 1) / (img.naturalWidth || 1);
  const cellW = OUTPUT_W / cols;
  const font = cellW / GLYPH_RATIO;
  const cellH = font * LINE_HEIGHT;
  const rows = clamp(Math.round(cols * ratio * (cellW / cellH)), 16, 520);

  const off = document.createElement("canvas");
  off.width = cols;
  off.height = rows;
  const ctx = off.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return {
      cols,
      rows,
      val: new Float32Array(cols * rows),
      cellW,
      cellH,
      font,
    };
  }

  // Composite transparency on white, then sample.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, cols, rows);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, cols, rows);

  const { data } = ctx.getImageData(0, 0, cols, rows);
  const total = cols * rows;
  const bright = new Float32Array(total);
  const hist = new Uint32Array(256);

  for (let i = 0; i < total; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    // Rec. 601 luma — perceptually correct greyscale
    const v = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    bright[i] = v;
    hist[Math.round(v * 255)]++;
  }

  // 2 % / 98 % percentile auto-levels (robust to blown-out or dark photos).
  let acc = 0;
  let lo = 0;
  let hi = 255;
  const lowTarget = total * 0.02;
  const highTarget = total * 0.98;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= lowTarget) {
      lo = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= highTarget) {
      hi = v;
      break;
    }
  }
  if (hi - lo < 8) {
    lo = 0;
    hi = 255;
  }

  const val = new Float32Array(total);
  const span = hi - lo;
  for (let i = 0; i < total; i++) {
    val[i] = clamp((bright[i] * 255 - lo) / span, 0, 1);
  }

  return { cols, rows, val, cellW, cellH, font };
}

export default function BinaryLab() {
  const [src, setSrc] = useState<string | null>(null);
  const [fileName, setFileName] = useState("portrait");
  const [cols, setCols] = useState(80);
  const [contrast, setContrast] = useState(1.6);
  const [threshold, setThreshold] = useState(0.5);
  const [invert, setInvert] = useState(true);
  const [status, setStatus] = useState<Status>("idle");
  const [progress, setProgress] = useState(0);
  const [dims, setDims] = useState({ cols: 0, rows: 0 });
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState("");

  const imgRef = useRef<HTMLImageElement | null>(null);
  const gridRef = useRef<Grid | null>(null);
  const lastColsRef = useRef(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const optsRef = useRef({ cols, contrast, threshold, invert });
  optsRef.current = { cols, contrast, threshold, invert };

  const paint = useCallback((grid: Grid, opts: Opts, animate: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    cancelAnimationFrame(rafRef.current);

    const { cols: c, rows: r, val, cellW, cellH, font } = grid;
    const W = Math.round(c * cellW);
    const H = Math.round(r * cellH);
    canvas.width = W;
    canvas.height = H;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = opts.invert ? "#08070c" : "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = "top";

    const gain = 1 + (opts.contrast - 1) * 1.2;

    // Four discrete binary tones reproduce skin / fabric mid-tones while the
    // darkest and lightest regions stay pure black and white.
    const levels = new Uint8Array(c * r);
    const cuts = [0.3, 0.5, 0.7];

    for (let row = 0; row < r; row++) {
      for (let col = 0; col < c; col++) {
        const i = row * c + col;
        const dark = 1 - val[i];
        // Threshold + contrast: 0.5 = toggle point, gain = separation.
        let score = (dark - opts.threshold) * gain + 0.5;
        // Small ordered dither smooths the tone boundaries.
        score += BAYER[row & 3][col & 3] * 0.12;
        levels[i] =
          score >= cuts[2] ? 3 : score >= cuts[1] ? 2 : score >= cuts[0] ? 1 : 0;
      }
    }

    const palette = opts.invert
      ? ["#454545", "#6f6f6f", "#a8a8a8", "#ffffff"]
      : ["#bdbdbd", "#8f8f8f", "#565656", "#000000"];
    const fonts = [
      `400 ${font}px ${FONT_STACK}`,
      `500 ${font}px ${FONT_STACK}`,
      `600 ${font}px ${FONT_STACK}`,
      `800 ${font}px ${FONT_STACK}`,
    ];
    const glyph = (row: number, col: number) => ((row + col) & 1 ? "1" : "0");

    let drawn = 0;
    const drawRows = (upto: number) => {
      for (let row = drawn; row < upto; row++) {
        // Lightest tone first, then darker passes on top.
        for (let level = 0; level < 4; level++) {
          const tone = opts.invert ? 3 - level : level;
          ctx.font = fonts[tone];
          ctx.fillStyle = palette[tone];
          for (let col = 0; col < c; col++) {
            if (levels[row * c + col] === level) {
              ctx.fillText(glyph(row, col), col * cellW, row * cellH);
            }
          }
        }
      }
      drawn = upto;
    };

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!animate || reduce) {
      drawRows(r);
      setProgress(100);
      setStatus("done");
      return;
    }

    setStatus("animating");
    setProgress(0);
    const perFrame = Math.max(1, Math.ceil(r / 46));
    let row = 0;

    const frame = () => {
      row = Math.min(r, row + perFrame);
      drawRows(row);
      setProgress(Math.round((row / r) * 100));
      if (row < r) {
        rafRef.current = requestAnimationFrame(frame);
      } else {
        setStatus("done");
      }
    };
    rafRef.current = requestAnimationFrame(frame);
  }, []);

  /* decode a new photo */
  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    setStatus("loading");
    setProgress(0);
    setError("");

    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      const grid = computeGrid(img, optsRef.current.cols);
      gridRef.current = grid;
      lastColsRef.current = optsRef.current.cols;
      setDims({ cols: grid.cols, rows: grid.rows });

      // Pick the polarity that gives the subject the strongest separation:
      // dark photos render white-on-black, bright photos black-on-white.
      let sum = 0;
      for (let i = 0; i < grid.val.length; i++) sum += grid.val[i];
      const mean = grid.val.length ? sum / grid.val.length : 0.5;
      const forced = new URLSearchParams(window.location.search).get("invert");
      const chosen =
        forced === "1" ? true : forced === "0" ? false : mean < 0.5;
      setInvert(chosen);

      requestAnimationFrame(() => {
        if (!cancelled) paint(grid, { ...optsRef.current, invert: chosen }, true);
      });
    };
    img.onerror = () => {
      if (!cancelled) {
        setStatus("error");
        setError("Is image ko read nahi kar paya — dusri photo try karo.");
      }
    };
    img.src = src;

    return () => {
      cancelled = true;
    };
  }, [src, paint]);

  /* live controls — recalculate grid only when detail changes */
  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;
    const t = setTimeout(() => {
      let grid = gridRef.current;
      if (!grid || lastColsRef.current !== cols) {
        grid = computeGrid(img, cols);
        gridRef.current = grid;
        lastColsRef.current = cols;
        setDims({ cols: grid.cols, rows: grid.rows });
      }
      paint(grid, { contrast, threshold, invert }, false);
    }, 90);
    return () => clearTimeout(t);
  }, [cols, contrast, threshold, invert, paint]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  /* optional deep-link demo: /?sample=1 */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("sample")) {
      setFileName("binary-bot");
      setSrc(SAMPLE);
      if (params.get("invert") === "1") setInvert(true);
    }
  }, []);

  const pickFile = (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Sirf image files chalengi (JPG, PNG, WebP).");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("Photo 15 MB se chhoti honi chahiye.");
      return;
    }
    setError("");
    setFileName(file.name.replace(/\.[^.]+$/, "") || "portrait");
    const reader = new FileReader();
    reader.onload = () => setSrc(String(reader.result));
    reader.onerror = () => setError("File read nahi ho payi, dobara try karo.");
    reader.readAsDataURL(file);
  };

  const loadSample = () => {
    setError("");
    setFileName("binary-bot");
    setSrc(SAMPLE);
  };

  const downloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `dev-binary-${fileName || "portrait"}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
    }, "image/png");
  };

  const downloadTxt = () => {
    const grid = gridRef.current;
    if (!grid) return;
    const lines: string[] = [];
    for (let r = 0; r < grid.rows; r++) {
      let line = "";
      for (let c = 0; c < grid.cols; c++) {
        const dark = 1 - grid.val[r * grid.cols + c];
        line += dark >= threshold ? "1" : "0";
      }
      lines.push(line);
    }
    const url = URL.createObjectURL(
      new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" })
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `dev-binary-${fileName || "portrait"}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  };

  const bits = dims.cols * dims.rows;

  return (
    <section className="section wrap" id="lab">
      <RevealHead />

      <div className="binlab">
        <div
          className={`binlab-stage${dragOver ? " is-over" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            pickFile(e.dataTransfer.files?.[0]);
          }}
        >
          {!src ? (
            <div
              className="binlab-drop"
              role="button"
              tabIndex={0}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
              }}
            >
              <span className="binlab-icon" aria-hidden="true">
                🖼️
              </span>
              <strong>Drop a photo here</strong>
              <span className="binlab-hint">or click to choose — JPG, PNG, WebP</span>
              <span
                className="btn binlab-sample"
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  loadSample();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.stopPropagation();
                    loadSample();
                  }
                }}
              >
                Try a sample ✦
              </span>
            </div>
          ) : (
            <>
              <canvas
                ref={canvasRef}
                className="binlab-canvas"
                aria-label="Binary portrait preview"
              />
              {(status === "animating" || status === "loading") && (
                <div
                  className="binlab-progress"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progress}
                >
                  <span style={{ width: `${progress}%` }} />
                </div>
              )}
            </>
          )}

          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            hidden
            aria-label="Upload a photo"
            onChange={(e) => pickFile(e.target.files?.[0])}
          />
        </div>

        <aside className="binlab-panel">
          <div className="binlab-panel-head">
            <span className="binlab-badge">🔒 100% local</span>
            <span className="binlab-status" aria-live="polite">
              {status === "animating"
                ? `Building… ${progress}%`
                : status === "loading"
                ? "Decoding photo…"
                : bits > 0
                ? `${dims.cols} × ${dims.rows} chars · ${bits.toLocaleString()} bits`
                : "Waiting for a photo"}
            </span>
          </div>

          <div className="binlab-row">
            <label htmlFor="binlab-cols">
              Detail <b>{cols} cols</b>
            </label>
            <input
              id="binlab-cols"
              type="range"
              min={50}
              max={160}
              step={10}
              value={cols}
              onChange={(e) => setCols(Number(e.target.value))}
            />
          </div>

          <div className="binlab-row">
            <label htmlFor="binlab-contrast">
              Contrast <b>{contrast.toFixed(1)}×</b>
            </label>
            <input
              id="binlab-contrast"
              type="range"
              min={1}
              max={3}
              step={0.1}
              value={contrast}
              onChange={(e) => setContrast(Number(e.target.value))}
            />
          </div>

          <div className="binlab-row">
            <label htmlFor="binlab-threshold">
              Threshold <b>{Math.round(threshold * 100)}%</b>
            </label>
            <input
              id="binlab-threshold"
              type="range"
              min={25}
              max={75}
              step={1}
              value={Math.round(threshold * 100)}
              onChange={(e) => setThreshold(Number(e.target.value) / 100)}
            />
          </div>

          <button
            type="button"
            className={`binlab-toggle${invert ? " is-on" : ""}`}
            aria-pressed={invert}
            onClick={() => setInvert((v) => !v)}
          >
            <span aria-hidden="true">◐</span>
            Invert colors: {invert ? "On" : "Off"}
          </button>

          <div className="binlab-actions">
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={downloadPng}
              disabled={status !== "done"}
            >
              Download PNG <span>↓</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-block"
              onClick={downloadTxt}
              disabled={!bits}
            >
              Download .txt
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-block"
              onClick={() => inputRef.current?.click()}
            >
              {src ? "Change photo" : "Choose photo"}
            </button>
          </div>

          {error && <p className="binlab-error">{error}</p>}

          <p className="binlab-note">
            Photo sirf tumhare browser me process hoti hai — kahin upload nahi
            hoti. Download karke free me share karo. ✦
          </p>
        </aside>
      </div>
    </section>
  );
}

function RevealHead() {
  return (
    <div className="section-head">
      <span className="eyebrow">
        <span className="eyebrow-num">03</span> Binary Lab
      </span>
      <h2 className="h2">
        Turn yourself into <span className="underline-sky">0s &amp; 1s</span>.
      </h2>
      <p className="section-sub">
        Upload any photo and watch it rebuild itself out of binary digits. Pure
        browser magic — no server, no upload, no waiting.
      </p>
    </div>
  );
}
