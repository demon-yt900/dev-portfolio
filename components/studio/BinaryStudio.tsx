"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { useEco } from "@/components/ecosystem/EcosystemShell";

const FONT_STACK =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';
const OUTPUT_W = 1600;
const GLYPH_RATIO = 0.62;
const LINE_HEIGHT = 1.04;
const MAX_BYTES = 15 * 1024 * 1024;
const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
].map((row) => row.map((value) => (value + 0.5) / 16 - 0.5));

const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
  <rect width="600" height="600" fill="#ffffff"/>
  <circle cx="300" cy="300" r="210" fill="none" stroke="#111111" stroke-width="18"/>
  <rect x="176" y="230" width="94" height="114" rx="22" fill="#111111"/>
  <rect x="330" y="230" width="94" height="114" rx="22" fill="#111111"/>
  <path d="M204 414 q96 68 192 0" stroke="#111111" stroke-width="18" fill="none" stroke-linecap="round"/>
  <line x1="300" y1="92" x2="300" y2="148" stroke="#111111" stroke-width="16"/>
  <circle cx="300" cy="78" r="24" fill="#111111"/>
</svg>`;
const SAMPLE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SAMPLE_SVG)}`;

type Grid = {
  cols: number;
  rows: number;
  val: Float32Array;
  cellW: number;
  cellH: number;
  font: number;
};

type Preset = {
  id: string;
  label: string;
  fg: string;
  bg: string;
  contrast: number;
  brightness: number;
  threshold: number;
  mode: "binary" | "ascii";
};

const PRESETS: Preset[] = [
  { id: "classic", label: "Classic", fg: "#f4f4f4", bg: "#08070c", contrast: 1.7, brightness: 0, threshold: 0.5, mode: "binary" },
  { id: "neon", label: "Neon", fg: "#c8f53c", bg: "#07110a", contrast: 1.9, brightness: 0.04, threshold: 0.48, mode: "binary" },
  { id: "blueprint", label: "Blueprint", fg: "#7ee0ff", bg: "#06121c", contrast: 1.55, brightness: 0.06, threshold: 0.52, mode: "ascii" },
  { id: "paper", label: "Paper", fg: "#14110f", bg: "#fff7ea", contrast: 1.45, brightness: -0.02, threshold: 0.5, mode: "ascii" },
  { id: "matrix", label: "Matrix", fg: "#39ff88", bg: "#020a05", contrast: 2.1, brightness: 0.02, threshold: 0.46, mode: "binary" },
];

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function computeGrid(img: HTMLImageElement, cols: number): Grid {
  const ratio = (img.naturalHeight || 1) / (img.naturalWidth || 1);
  const cellW = OUTPUT_W / cols;
  const font = cellW / GLYPH_RATIO;
  const cellH = font * LINE_HEIGHT;
  const rows = clamp(Math.round(cols * ratio * (cellW / cellH)), 16, 420);

  const off = document.createElement("canvas");
  off.width = cols;
  off.height = rows;
  const ctx = off.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { cols, rows, val: new Float32Array(cols * rows), cellW, cellH, font };

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, cols, rows);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, cols, rows);
  const { data } = ctx.getImageData(0, 0, cols, rows);
  const total = cols * rows;
  const val = new Float32Array(total);
  const hist = new Uint32Array(256);

  for (let i = 0; i < total; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const brightness = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    val[i] = brightness;
    hist[Math.round(brightness * 255)]++;
  }

  let acc = 0;
  let lo = 0;
  let hi = 255;
  const lowTarget = total * 0.02;
  const highTarget = total * 0.98;
  for (let value = 0; value < 256; value++) {
    acc += hist[value];
    if (acc >= lowTarget) {
      lo = value;
      break;
    }
  }
  acc = 0;
  for (let value = 0; value < 256; value++) {
    acc += hist[value];
    if (acc >= highTarget) {
      hi = value;
      break;
    }
  }
  if (hi - lo < 8) {
    lo = 0;
    hi = 255;
  }
  const span = hi - lo;
  for (let i = 0; i < total; i++) {
    val[i] = clamp((val[i] * 255 - lo) / span, 0, 1);
  }

  return { cols, rows, val, cellW, cellH, font };
}

function binaryFor(text: string) {
  return Array.from(new TextEncoder().encode(text))
    .map((byte) => byte.toString(2).padStart(8, "0"))
    .join(" ");
}

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export default function BinaryStudio() {
  const { toast } = useEco();
  const [tab, setTab] = useState<"image" | "text" | "matrix">("image");

  /* image state */
  const [src, setSrc] = useState<string | null>(null);
  const [fileName, setFileName] = useState("portrait");
  const [cols, setCols] = useState(88);
  const [contrast, setContrast] = useState(1.7);
  const [brightness, setBrightness] = useState(0);
  const [threshold, setThreshold] = useState(0.5);
  const [invert, setInvert] = useState(true);
  const [fg, setFg] = useState("#f4f4f4");
  const [bg, setBg] = useState("#08070c");
  const [mode, setMode] = useState<"binary" | "ascii">("binary");
  const [preset, setPreset] = useState("classic");
  const [animate, setAnimate] = useState(true);
  const [grid, setGrid] = useState<Grid | null>(null);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState<"idle" | "loading" | "drawing" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const [dragOver, setDragOver] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const rafRef = useRef(0);
  const lastColsRef = useRef(0);

  const loadPreset = (next: Preset) => {
    setPreset(next.id);
    setFg(next.fg);
    setBg(next.bg);
    setContrast(next.contrast);
    setBrightness(next.brightness);
    setThreshold(next.threshold);
    setMode(next.mode);
    setInvert(next.id !== "paper");
  };

  const paint = useCallback(
    (target: Grid, shouldAnimate: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      cancelAnimationFrame(rafRef.current);
      const { cols: c, rows: r, val, cellW, cellH, font } = target;
      canvas.width = Math.round(c * cellW);
      canvas.height = Math.round(r * cellH);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.textBaseline = "top";
      ctx.font = `600 ${font}px ${FONT_STACK}`;
      ctx.fillStyle = fg;

      const gain = 1 + (contrast - 1) * 1.15;
      const ramp = " .:-=+*#%@";
      const glyphAt = (row: number, col: number) => {
        const index = row * c + col;
        let score = (1 - val[index] - threshold) * gain + 0.5 + brightness;
        score = clamp(score, 0, 1);
        if (mode === "ascii") {
          const rampIndex = Math.round(score * (ramp.length - 1));
          return ramp[rampIndex];
        }
        const bit = score >= 0.5 ? "1" : "0";
        return invert ? (bit === "1" ? "0" : "1") : bit;
      };

      let drawn = 0;
      const drawRows = (upto: number) => {
        for (let row = drawn; row < upto; row++) {
          let line = "";
          for (let col = 0; col < c; col++) line += glyphAt(row, col);
          ctx.fillText(line, 0, row * cellH);
        }
        drawn = upto;
      };

      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!shouldAnimate || reduced) {
        drawRows(r);
        setProgress(100);
        setStatus("done");
        return;
      }

      setStatus("drawing");
      setProgress(0);
      const perFrame = Math.max(1, Math.ceil(r / 42));
      let row = 0;
      const frame = () => {
        row = Math.min(r, row + perFrame);
        drawRows(row);
        setProgress(Math.round((row / r) * 100));
        if (row < r) rafRef.current = requestAnimationFrame(frame);
        else setStatus("done");
      };
      rafRef.current = requestAnimationFrame(frame);
    },
    [bg, brightness, contrast, fg, invert, mode, threshold]
  );

  /* load image once */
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
      const next = computeGrid(img, cols);
      lastColsRef.current = cols;
      setGrid(next);
      setStatus("done");
      requestAnimationFrame(() => paint(next, animate));
    };
    img.onerror = () => {
      if (cancelled) return;
      setError("This image could not be decoded. Try JPG, PNG or WebP.");
      setStatus("error");
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  /* recompute when detail changes */
  useEffect(() => {
    if (!imgRef.current || lastColsRef.current === cols) return;
    const timer = setTimeout(() => {
      const next = computeGrid(imgRef.current as HTMLImageElement, cols);
      lastColsRef.current = cols;
      setGrid(next);
      paint(next, false);
    }, 80);
    return () => clearTimeout(timer);
  }, [cols, paint]);

  /* repaint controls */
  useEffect(() => {
    if (!grid) return;
    paint(grid, false);
  }, [bg, brightness, contrast, fg, grid, invert, mode, paint, threshold]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const pickFile = (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please choose an image file.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("Photo must be smaller than 15 MB.");
      return;
    }
    setError("");
    setFileName(file.name.replace(/\.[^.]+$/, "") || "portrait");
    const reader = new FileReader();
    reader.onload = () => setSrc(String(reader.result));
    reader.onerror = () => setError("Could not read that file.");
    reader.readAsDataURL(file);
  };

  const exportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      downloadBlob(`dev-binary-${fileName || "portrait"}.png`, blob);
      toast("PNG downloaded");
    }, "image/png");
  };

  const exportTxt = () => {
    if (!grid) return;
    const lines: string[] = [];
    for (let row = 0; row < grid.rows; row++) {
      let line = "";
      for (let col = 0; col < grid.cols; col++) {
        const index = row * grid.cols + col;
        let score = (1 - grid.val[index] - threshold) * (1 + (contrast - 1) * 1.15) + 0.5 + brightness;
        score = clamp(score, 0, 1);
        if (mode === "ascii") {
          const ramp = " .:-=+*#%@";
          line += ramp[Math.round(score * (ramp.length - 1))];
        } else {
          const bit = score >= 0.5 ? "1" : "0";
          line += invert ? (bit === "1" ? "0" : "1") : bit;
        }
      }
      lines.push(line);
    }
    downloadBlob(
      `dev-binary-${fileName || "portrait"}.txt`,
      new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" })
    );
    toast("TXT downloaded");
  };

  const exportSvg = () => {
    if (!grid) return;
    const width = Math.round(grid.cols * grid.cellW);
    const height = Math.round(grid.rows * grid.cellH);
    const lines: string[] = [];
    for (let row = 0; row < grid.rows; row++) {
      let line = "";
      for (let col = 0; col < grid.cols; col++) {
        const index = row * grid.cols + col;
        let score = (1 - grid.val[index] - threshold) * (1 + (contrast - 1) * 1.15) + 0.5 + brightness;
        score = clamp(score, 0, 1);
        if (mode === "ascii") {
          const ramp = " .:-=+*#%@";
          line += ramp[Math.round(score * (ramp.length - 1))];
        } else {
          const bit = score >= 0.5 ? "1" : "0";
          line += invert ? (bit === "1" ? "0" : "1") : bit;
        }
      }
      lines.push(
        `<text x="0" y="${(row * grid.cellH + grid.font * 0.82).toFixed(2)}">${escapeXml(line)}</text>`
      );
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="100%" height="100%" fill="${bg}"/>
<g fill="${fg}" font-family="monospace" font-size="${grid.font.toFixed(2)}" font-weight="600" xml:space="preserve">
${lines.join("\n")}
</g>
</svg>`;
    downloadBlob(
      `dev-binary-${fileName || "portrait"}.svg`,
      new Blob([svg], { type: "image/svg+xml;charset=utf-8" })
    );
    toast("SVG downloaded");
  };

  return (
    <div className="studio">
      <div className="studio-tabs" role="tablist" aria-label="Binary studio modes">
        <button type="button" role="tab" aria-selected={tab === "image"} className={tab === "image" ? "is-active" : ""} onClick={() => setTab("image")}>
          Image → art
        </button>
        <button type="button" role="tab" aria-selected={tab === "text"} className={tab === "text" ? "is-active" : ""} onClick={() => setTab("text")}>
          Text → binary
        </button>
        <button type="button" role="tab" aria-selected={tab === "matrix"} className={tab === "matrix" ? "is-active" : ""} onClick={() => setTab("matrix")}>
          Matrix rain
        </button>
      </div>

      {tab === "image" && (
        <div className="studio-image-grid">
          <div
            className={`studio-stage${dragOver ? " is-over" : ""}`}
            onDragOver={(event: DragEvent<HTMLDivElement>) => {
              event.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(event: DragEvent<HTMLDivElement>) => {
              event.preventDefault();
              setDragOver(false);
              pickFile(event.dataTransfer.files?.[0]);
            }}
          >
            {!src ? (
              <div
                className="studio-drop"
                role="button"
                tabIndex={0}
                onClick={() => inputRef.current?.click()}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") inputRef.current?.click();
                }}
              >
                <span className="studio-drop-icon" aria-hidden="true">01</span>
                <strong>Drop a photo here</strong>
                <span>or click to choose · JPG, PNG, WebP · max 15 MB</span>
                <span className="studio-drop-actions">
                  <button type="button" className="eco-btn eco-btn-primary" onClick={(event) => { event.stopPropagation(); inputRef.current?.click(); }}>
                    Choose photo
                  </button>
                  <button
                    type="button"
                    className="eco-btn"
                    onClick={(event) => {
                      event.stopPropagation();
                      setSrc(SAMPLE);
                      setFileName("binary-bot");
                    }}
                  >
                    Try sample
                  </button>
                </span>
              </div>
            ) : (
              <>
                <canvas ref={canvasRef} className="studio-canvas" aria-label="Generated binary art preview" />
                {(status === "drawing" || status === "loading") && (
                  <div className="studio-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
                    <span style={{ width: `${progress}%` }} />
                  </div>
                )}
                <div className="studio-stage-tools">
                  <button type="button" className="eco-btn" onClick={() => inputRef.current?.click()}>Change photo</button>
                  <button type="button" className="eco-btn" onClick={() => { setAnimate(true); if (grid) paint(grid, true); }}>Replay</button>
                  <span className="eco-chip">{grid ? `${grid.cols} × ${grid.rows} · ${(grid.cols * grid.rows).toLocaleString()} glyphs` : "Processing"}</span>
                </div>
              </>
            )}
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              hidden
              aria-label="Upload a photo"
              onChange={(event) => {
                pickFile(event.target.files?.[0]);
                event.currentTarget.value = "";
              }}
            />
          </div>

          <aside className="studio-controls">
            <div className="studio-controls-head">
              <div>
                <span className="eco-kicker">Live controls</span>
                <h2>Make it yours</h2>
              </div>
              <span className={`eco-chip ${status === "done" ? "eco-chip-live" : ""}`}>{status === "done" ? "Ready" : status === "loading" ? "Loading" : status === "drawing" ? "Drawing" : "Idle"}</span>
            </div>

            <div className="studio-preset-row">
              {PRESETS.map((item) => (
                <button key={item.id} type="button" className={`studio-preset${preset === item.id ? " is-active" : ""}`} onClick={() => loadPreset(item)}>
                  <i style={{ background: item.fg, borderColor: item.bg }} />
                  {item.label}
                </button>
              ))}
            </div>

            <div className="studio-control">
              <label htmlFor="studio-cols">Detail <b>{cols} cols</b></label>
              <input id="studio-cols" type="range" min={40} max={160} step={4} value={cols} onChange={(event) => setCols(Number(event.target.value))} />
            </div>
            <div className="studio-control">
              <label htmlFor="studio-contrast">Contrast <b>{contrast.toFixed(1)}×</b></label>
              <input id="studio-contrast" type="range" min={0.8} max={3} step={0.1} value={contrast} onChange={(event) => setContrast(Number(event.target.value))} />
            </div>
            <div className="studio-control">
              <label htmlFor="studio-brightness">Brightness <b>{brightness > 0 ? "+" : ""}{brightness.toFixed(2)}</b></label>
              <input id="studio-brightness" type="range" min={-0.3} max={0.3} step={0.02} value={brightness} onChange={(event) => setBrightness(Number(event.target.value))} />
            </div>
            <div className="studio-control">
              <label htmlFor="studio-threshold">Threshold <b>{Math.round(threshold * 100)}%</b></label>
              <input id="studio-threshold" type="range" min={0.2} max={0.8} step={0.01} value={threshold} onChange={(event) => setThreshold(Number(event.target.value))} />
            </div>

            <div className="studio-inline">
              <label className="studio-color">Foreground <input type="color" value={fg} onChange={(event) => setFg(event.target.value)} /></label>
              <label className="studio-color">Background <input type="color" value={bg} onChange={(event) => setBg(event.target.value)} /></label>
            </div>

            <div className="studio-inline">
              <button type="button" className={`studio-toggle${mode === "binary" ? " is-on" : ""}`} onClick={() => setMode("binary")}>Binary 0/1</button>
              <button type="button" className={`studio-toggle${mode === "ascii" ? " is-on" : ""}`} onClick={() => setMode("ascii")}>ASCII ramp</button>
              <button type="button" className={`studio-toggle${invert ? " is-on" : ""}`} onClick={() => setInvert((value) => !value)}>Invert</button>
            </div>

            {error && <div className="eco-error">{error}</div>}

            <div className="studio-export">
              <button type="button" className="eco-btn eco-btn-primary" onClick={exportPng} disabled={!grid}>Download PNG</button>
              <button type="button" className="eco-btn" onClick={exportSvg} disabled={!grid}>Download SVG</button>
              <button type="button" className="eco-btn" onClick={exportTxt} disabled={!grid}>Download TXT</button>
            </div>

            <p className="studio-note">
              Processing happens entirely in your browser. The photo is never uploaded. The canvas and exports are generated from a local luminance grid.
            </p>
          </aside>
        </div>
      )}

      {tab === "text" && <TextBinaryTool />}
      {tab === "matrix" && <MatrixTool />}
    </div>
  );
}

function TextBinaryTool() {
  const { toast } = useEco();
  const [input, setInput] = useState("Always dream beyond your means.");
  const [mode, setMode] = useState<"encode" | "decode">("encode");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  const run = () => {
    try {
      if (mode === "encode") {
        setOutput(binaryFor(input));
        setError("");
      } else {
        const bits = input.replace(/[^01]/g, "");
        if (!bits || bits.length % 8 !== 0) throw new Error("Binary input must contain complete 8-bit groups.");
        const bytes = new Uint8Array(bits.match(/.{8}/g)!.map((group) => parseInt(group, 2)));
        setOutput(new TextDecoder().decode(bytes));
        setError("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not convert that value.");
      setOutput("");
    }
  };

  useEffect(run, []);

  return (
    <div className="studio-text-tool">
      <div className="studio-text-copy">
        <span className="eco-kicker">Text converter</span>
        <h2>Words in. Bits out.</h2>
        <p>Encode UTF-8 text into 8-bit binary groups, or paste binary back to text. Useful for teaching, art and debugging.</p>
        <div className="studio-inline">
          <button type="button" className={`studio-toggle${mode === "encode" ? " is-on" : ""}`} onClick={() => setMode("encode")}>Text → binary</button>
          <button type="button" className={`studio-toggle${mode === "decode" ? " is-on" : ""}`} onClick={() => setMode("decode")}>Binary → text</button>
        </div>
        <label className="studio-text-label" htmlFor="studio-text-input">{mode === "encode" ? "Text" : "Binary groups"}</label>
        <textarea id="studio-text-input" className="studio-textarea" value={input} onChange={(event) => setInput(event.target.value)} spellCheck={false} />
        <div className="studio-inline">
          <button type="button" className="eco-btn eco-btn-primary" onClick={run}>{mode === "encode" ? "Encode" : "Decode"}</button>
          <button type="button" className="eco-btn" onClick={() => { void navigator.clipboard.writeText(output); toast("Copied"); }} disabled={!output}>Copy output</button>
        </div>
        {error && <div className="eco-error">{error}</div>}
      </div>
      <div className="studio-text-output">
        <span className="eco-label">Output</span>
        <pre>{output || "Your converted value appears here."}</pre>
      </div>
    </div>
  );
}

function MatrixTool() {
  const { toast } = useEco();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState(16);
  const [density, setDensity] = useState(18);
  const [color, setColor] = useState("#39ff88");
  const rafRef = useRef(0);
  const stateRef = useRef<{ drops: number[]; columns: number; fontSize: number }>({ drops: [], columns: 0, fontSize: 18 });

  const stop = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    setRunning(false);
  }, []);

  useEffect(() => {
    if (!running) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(320, Math.round(rect.width * dpr));
      canvas.height = Math.max(320, Math.round(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const fontSize = Math.max(12, Math.min(24, density));
      const columns = Math.max(10, Math.floor(rect.width / fontSize));
      stateRef.current = {
        columns,
        fontSize,
        drops: Array.from({ length: columns }, () => Math.random() * (rect.height / fontSize)),
      };
      ctx.fillStyle = "#020604";
      ctx.fillRect(0, 0, rect.width, rect.height);
    };
    resize();
    window.addEventListener("resize", resize);

    const chars = "01アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789";
    let last = 0;
    const draw = (time: number) => {
      rafRef.current = requestAnimationFrame(draw);
      if (time - last < 1000 / Math.max(6, 60 - speed)) return;
      last = time;
      const rect = canvas.getBoundingClientRect();
      ctx.fillStyle = "rgba(2, 6, 4, 0.08)";
      ctx.fillRect(0, 0, rect.width, rect.height);
      ctx.font = `600 ${stateRef.current.fontSize}px ${FONT_STACK}`;
      for (let i = 0; i < stateRef.current.columns; i++) {
        const char = chars[Math.floor(Math.random() * chars.length)];
        const x = i * stateRef.current.fontSize;
        const y = stateRef.current.drops[i] * stateRef.current.fontSize;
        ctx.fillStyle = Math.random() > 0.96 ? "#ffffff" : color;
        ctx.fillText(char, x, y);
        if (y > rect.height && Math.random() > 0.975) stateRef.current.drops[i] = 0;
        stateRef.current.drops[i] += 0.9;
      }
    };
    rafRef.current = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafRef.current);
      window.removeEventListener("resize", resize);
    };
  }, [color, density, running, speed]);

  return (
    <div className="studio-matrix">
      <div className="studio-matrix-stage">
        <canvas ref={canvasRef} className="studio-matrix-canvas" aria-label="Matrix rain animation" />
        {!running && (
          <div className="studio-matrix-overlay">
            <span className="studio-drop-icon">01</span>
            <strong>Matrix rain</strong>
            <p>A canvas animation with adjustable speed, density and colour.</p>
            <button type="button" className="eco-btn eco-btn-primary" onClick={() => setRunning(true)}>Start rain</button>
          </div>
        )}
        {running && (
          <div className="studio-matrix-tools">
            <button type="button" className="eco-btn" onClick={stop}>Pause</button>
            <button
              type="button"
              className="eco-btn"
              onClick={() => {
                const canvas = canvasRef.current;
                if (!canvas) return;
                canvas.toBlob((blob) => {
                  if (blob) downloadBlob("dev-matrix-rain.png", blob);
                  toast("Frame downloaded");
                }, "image/png");
              }}
            >
              Save frame
            </button>
          </div>
        )}
      </div>
      <aside className="studio-controls">
        <span className="eco-kicker">Matrix controls</span>
        <h2>Green screen energy.</h2>
        <div className="studio-control">
          <label htmlFor="matrix-speed">Speed <b>{speed}</b></label>
          <input id="matrix-speed" type="range" min={2} max={50} value={speed} onChange={(event) => setSpeed(Number(event.target.value))} />
        </div>
        <div className="studio-control">
          <label htmlFor="matrix-density">Density <b>{density}px</b></label>
          <input id="matrix-density" type="range" min={12} max={28} value={density} onChange={(event) => setDensity(Number(event.target.value))} />
        </div>
        <label className="studio-color">Colour <input type="color" value={color} onChange={(event) => setColor(event.target.value)} /></label>
        <p className="studio-note">This is a visual canvas simulation. It does not run code, access a shell or collect anything.</p>
      </aside>
    </div>
  );
}
