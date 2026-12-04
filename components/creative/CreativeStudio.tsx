"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import jsQR from "jsqr";
import { useEco } from "@/components/ecosystem/EcosystemShell";

type Tab = "image" | "palette" | "gradient" | "favicon" | "scan";

const MAX_FILE = 20 * 1024 * 1024;

function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function human(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function readImage(file: File): Promise<{ image: HTMLImageElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => resolve({ image, url });
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This file could not be decoded as an image."));
    };
    image.src = url;
  });
}

function rgbToHex(r: number, g: number, b: number) {
  return `#${[r, g, b].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

/* ============================== IMAGE ============================== */

function ImageTool() {
  const { toast } = useEco();
  const [source, setSource] = useState<HTMLImageElement | null>(null);
  const [srcUrl, setSrcUrl] = useState("");
  const [name, setName] = useState("image");
  const [size, setSize] = useState(0);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [lock, setLock] = useState(true);
  const [format, setFormat] = useState<"image/jpeg" | "image/png" | "image/webp">("image/jpeg");
  const [quality, setQuality] = useState(0.82);
  const [result, setResult] = useState<{ url: string; bytes: number; width: number; height: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (srcUrl) URL.revokeObjectURL(srcUrl); }, [srcUrl]);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const load = async (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file.");
      return;
    }
    if (file.size > MAX_FILE) {
      setError("Image must be smaller than 20 MB.");
      return;
    }
    try {
      const { image } = await readImage(file);
      if (srcUrl) URL.revokeObjectURL(srcUrl);
      setSource(image);
      setSrcUrl(image.src);
      setName(file.name.replace(/\.[^.]+$/, "") || "image");
      setSize(file.size);
      setWidth(image.naturalWidth);
      setHeight(image.naturalHeight);
      setResult(null);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that image.");
    }
  };

  const onWidth = (value: number) => {
    const next = Math.max(1, Math.min(12000, Math.round(value) || 1));
    setWidth(next);
    if (lock && source) setHeight(Math.max(1, Math.round((next / source.naturalWidth) * source.naturalHeight)));
  };

  const onHeight = (value: number) => {
    const next = Math.max(1, Math.min(12000, Math.round(value) || 1));
    setHeight(next);
    if (lock && source) setWidth(Math.max(1, Math.round((next / source.naturalHeight) * source.naturalWidth)));
  };

  const render = useCallback(async () => {
    if (!source) return;
    setBusy(true);
    setError("");
    try {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is not available.");
      if (format === "image/jpeg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source, 0, 0, width, height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, format, format === "image/png" ? undefined : quality)
      );
      if (!blob) throw new Error("Could not encode the image.");
      if (result) URL.revokeObjectURL(result.url);
      setResult({ url: URL.createObjectURL(blob), bytes: blob.size, width, height });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Conversion failed.");
    } finally {
      setBusy(false);
    }
  }, [format, height, quality, result, source, width]);

  useEffect(() => {
    if (source) void render();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, width, height, format, quality]);

  const ext = format === "image/png" ? "png" : format === "image/webp" ? "webp" : "jpg";

  return (
    <div className="crt-grid-2">
      <div className="crt-stack">
        <div
          className="crt-drop"
          onClick={() => fileRef.current?.click()}
          onDragOver={(event: DragEvent<HTMLDivElement>) => event.preventDefault()}
          onDrop={(event: DragEvent<HTMLDivElement>) => {
            event.preventDefault();
            void load(event.dataTransfer.files?.[0]);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") fileRef.current?.click();
          }}
        >
          {srcUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={srcUrl} alt="Source preview" />
          ) : (
            <div className="crt-drop-empty">
              <span>◈</span>
              <strong>Drop an image</strong>
              <small>JPG, PNG, WebP or GIF · max 20 MB</small>
            </div>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          aria-label="Choose an image"
          onChange={(event: ChangeEvent<HTMLInputElement>) => {
            void load(event.target.files?.[0]);
            event.currentTarget.value = "";
          }}
        />
        {source && (
          <div className="crt-meta">
            <span>{name}</span>
            <span>{source.naturalWidth} × {source.naturalHeight}</span>
            <span>{human(size)}</span>
          </div>
        )}
      </div>

      <div className="crt-stack">
        <div className="crt-row">
          <label className="crt-field">
            Width
            <input type="number" min={1} max={12000} value={width} onChange={(event) => onWidth(Number(event.target.value))} />
          </label>
          <label className="crt-field">
            Height
            <input type="number" min={1} max={12000} value={height} onChange={(event) => onHeight(Number(event.target.value))} />
          </label>
          <label className="crt-check">
            <input type="checkbox" checked={lock} onChange={(event) => setLock(event.target.checked)} />
            Keep ratio
          </label>
        </div>

        <div className="crt-row">
          <label className="crt-field">
            Format
            <select value={format} onChange={(event) => setFormat(event.target.value as typeof format)}>
              <option value="image/jpeg">JPEG</option>
              <option value="image/png">PNG</option>
              <option value="image/webp">WebP</option>
            </select>
          </label>
          {format !== "image/png" && (
            <label className="crt-field crt-field-grow">
              Quality <b>{Math.round(quality * 100)}%</b>
              <input type="range" min={0.3} max={1} step={0.01} value={quality} onChange={(event) => setQuality(Number(event.target.value))} />
            </label>
          )}
        </div>

        {error && <div className="eco-error">{error}</div>}

        {result && (
          <>
            <div className="crt-result">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={result.url} alt="Converted preview" />
              <div>
                <b>{result.width} × {result.height}</b>
                <span>{human(result.bytes)}</span>
                <span className={result.bytes < size ? "crt-good" : "crt-warn"}>
                  {size ? `${Math.round((1 - result.bytes / size) * 100)}% smaller` : "ready"}
                </span>
              </div>
            </div>
            <button
              type="button"
              className="eco-btn eco-btn-primary"
              onClick={() => {
                fetch(result.url)
                  .then((response) => response.blob())
                  .then((blob) => {
                    downloadBlob(`${name}-${result.width}x${result.height}.${ext}`, blob);
                    toast("Image downloaded");
                  });
              }}
            >
              Download {ext.toUpperCase()}
            </button>
          </>
        )}
        {busy && <p className="crt-note">Encoding…</p>}
        <p className="crt-note">
          Resizing and compression happen on a local canvas. Nothing is uploaded.
          Animated GIFs become a single frame.
        </p>
      </div>
    </div>
  );
}

/* ============================== PALETTE ============================== */

function PaletteTool() {
  const { toast } = useEco();
  const [colors, setColors] = useState<{ hex: string; count: number }[]>([]);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const extract = async (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file.");
      return;
    }
    try {
      const { image } = await readImage(file);
      const canvas = document.createElement("canvas");
      const w = 160;
      const h = Math.max(1, Math.round((image.naturalHeight / image.naturalWidth) * w));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Canvas is not available.");
      ctx.drawImage(image, 0, 0, w, h);
      const { data } = ctx.getImageData(0, 0, w, h);
      const buckets = new Map<string, { r: number; g: number; b: number; count: number }>();
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 40) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
        const bucket = buckets.get(key);
        if (bucket) {
          bucket.r += r;
          bucket.g += g;
          bucket.b += b;
          bucket.count++;
        } else {
          buckets.set(key, { r, g, b, count: 1 });
        }
      }
      const list = Array.from(buckets.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 8)
        .map((bucket) => ({
          hex: rgbToHex(Math.round(bucket.r / bucket.count), Math.round(bucket.g / bucket.count), Math.round(bucket.b / bucket.count)),
          count: bucket.count,
        }));
      setColors(list);
      setPreview(image.src);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that image.");
    }
  };

  return (
    <div className="crt-grid-2">
      <div className="crt-stack">
        <div
          className="crt-drop"
          onClick={() => fileRef.current?.click()}
          onDragOver={(event: DragEvent<HTMLDivElement>) => event.preventDefault()}
          onDrop={(event: DragEvent<HTMLDivElement>) => {
            event.preventDefault();
            void extract(event.dataTransfer.files?.[0]);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") fileRef.current?.click();
          }}
        >
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Palette source" />
          ) : (
            <div className="crt-drop-empty">
              <span>◐</span>
              <strong>Extract a palette</strong>
              <small>Drop an image to pull its dominant colours</small>
            </div>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          aria-label="Choose an image for palette extraction"
          onChange={(event) => {
            void extract(event.target.files?.[0]);
            event.currentTarget.value = "";
          }}
        />
        {error && <div className="eco-error">{error}</div>}
      </div>

      <div className="crt-stack">
        {colors.length === 0 && <p className="crt-note">The eight most common colours will appear here with HEX and RGB values.</p>}
        <div className="crt-swatches">
          {colors.map((color) => (
            <button
              key={color.hex}
              type="button"
              className="crt-swatch"
              style={{ background: color.hex }}
              onClick={async () => {
                await navigator.clipboard.writeText(color.hex);
                toast(`${color.hex} copied`);
              }}
              title={`Copy ${color.hex}`}
            >
              <span>{color.hex}</span>
            </button>
          ))}
        </div>
        {colors.length > 0 && (
          <>
            <div className="crt-code">
              <div className="crt-code-head">
                <span>CSS variables</span>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(
                      `:root {\n${colors.map((color, index) => `  --color-${index + 1}: ${color.hex};`).join("\n")}\n}`
                    );
                    toast("CSS copied");
                  }}
                >
                  Copy
                </button>
              </div>
              <pre>{`:root {\n${colors.map((color, index) => `  --color-${index + 1}: ${color.hex};`).join("\n")}\n}`}</pre>
            </div>
            <p className="crt-note">Colours are quantised into buckets and averaged. Click a swatch to copy its HEX value.</p>
          </>
        )}
      </div>
    </div>
  );
}

/* ============================== GRADIENT ============================== */

const GRADIENT_PRESETS = [
  { a: "#ff6b1a", b: "#7a4cff", angle: 135 },
  { a: "#39ff88", b: "#06121c", angle: 160 },
  { a: "#ffd166", b: "#ff5ca8", angle: 120 },
  { a: "#7ee0ff", b: "#14110f", angle: 200 },
];

function GradientTool() {
  const { toast } = useEco();
  const [a, setA] = useState("#ff6b1a");
  const [b, setB] = useState("#7a4cff");
  const [angle, setAngle] = useState(135);
  const [type, setType] = useState<"linear" | "radial">("linear");
  const [shadow, setShadow] = useState(false);
  const [shadowColor, setShadowColor] = useState("#14110f");
  const [shadowBlur, setShadowBlur] = useState(24);
  const [shadowY, setShadowY] = useState(10);

  const gradient =
    type === "linear"
      ? `linear-gradient(${angle}deg, ${a}, ${b})`
      : `radial-gradient(circle at 50% 50%, ${a}, ${b})`;
  const boxShadow = shadow
    ? `0 ${shadowY}px ${shadowBlur}px ${shadowColor}40`
    : "none";
  const css = `background: ${gradient};\nbox-shadow: ${boxShadow};`;

  return (
    <div className="crt-grid-2">
      <div className="crt-stack">
        <div
          className="crt-gradient-preview"
          style={{ background: gradient, boxShadow: boxShadow === "none" ? undefined : boxShadow }}
        >
          <span>Preview</span>
        </div>
        <div className="crt-row">
          <label className="crt-field">
            Colour A
            <input type="color" value={a} onChange={(event) => setA(event.target.value)} />
          </label>
          <label className="crt-field">
            Colour B
            <input type="color" value={b} onChange={(event) => setB(event.target.value)} />
          </label>
          <label className="crt-field">
            Type
            <select value={type} onChange={(event) => setType(event.target.value as typeof type)}>
              <option value="linear">Linear</option>
              <option value="radial">Radial</option>
            </select>
          </label>
        </div>
        {type === "linear" && (
          <label className="crt-field">
            Angle <b>{angle}°</b>
            <input type="range" min={0} max={360} value={angle} onChange={(event) => setAngle(Number(event.target.value))} />
          </label>
        )}
        <div className="crt-presets">
          {GRADIENT_PRESETS.map((preset) => (
            <button
              key={`${preset.a}-${preset.b}`}
              type="button"
              style={{ background: `linear-gradient(${preset.angle}deg, ${preset.a}, ${preset.b})` }}
              onClick={() => {
                setA(preset.a);
                setB(preset.b);
                setAngle(preset.angle);
                setType("linear");
              }}
              aria-label={`Use ${preset.a} to ${preset.b} gradient`}
            />
          ))}
        </div>
      </div>

      <div className="crt-stack">
        <label className="crt-check">
          <input type="checkbox" checked={shadow} onChange={(event) => setShadow(event.target.checked)} />
          Add a matching box shadow
        </label>
        {shadow && (
          <>
            <div className="crt-row">
              <label className="crt-field">
                Shadow colour
                <input type="color" value={shadowColor} onChange={(event) => setShadowColor(event.target.value)} />
              </label>
              <label className="crt-field">
                Blur <b>{shadowBlur}px</b>
                <input type="range" min={0} max={80} value={shadowBlur} onChange={(event) => setShadowBlur(Number(event.target.value))} />
              </label>
            </div>
            <label className="crt-field">
              Offset Y <b>{shadowY}px</b>
              <input type="range" min={0} max={40} value={shadowY} onChange={(event) => setShadowY(Number(event.target.value))} />
            </label>
          </>
        )}
        <div className="crt-code">
          <div className="crt-code-head">
            <span>CSS</span>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(css);
                toast("CSS copied");
              }}
            >
              Copy
            </button>
          </div>
          <pre>{css}</pre>
        </div>
        <p className="crt-note">
          Copy the declaration into any element. Gradients are generated with
          plain CSS, so they stay crisp at every size.
        </p>
      </div>
    </div>
  );
}

/* ============================== FAVICON ============================== */

function FaviconTool() {
  const { toast } = useEco();
  const [mode, setMode] = useState<"text" | "image">("text");
  const [text, setText] = useState("D");
  const [bg, setBg] = useState("#ff6b1a");
  const [fg, setFg] = useState("#ffffff");
  const [shape, setShape] = useState<"rounded" | "circle" | "square">("rounded");
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [dataUrl, setDataUrl] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = 512;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, size, size);

    const radius = shape === "circle" ? size / 2 : shape === "rounded" ? size * 0.22 : 0;
    ctx.fillStyle = bg;
    ctx.beginPath();
    if (radius) {
      ctx.moveTo(radius, 0);
      ctx.arcTo(size, 0, size, size, radius);
      ctx.arcTo(size, size, 0, size, radius);
      ctx.arcTo(0, size, 0, 0, radius);
      ctx.arcTo(0, 0, size, 0, radius);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillRect(0, 0, size, size);
    }

    if (mode === "image" && image) {
      const ratio = Math.min(size / image.naturalWidth, size / image.naturalHeight);
      const w = image.naturalWidth * ratio;
      const h = image.naturalHeight * ratio;
      ctx.save();
      if (radius) {
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
        ctx.clip();
      }
      ctx.drawImage(image, (size - w) / 2, (size - h) / 2, w, h);
      ctx.restore();
    } else {
      ctx.fillStyle = fg;
      ctx.font = `800 ${size * 0.5}px "Baloo 2", "Space Grotesk", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text.slice(0, 3) || "D", size / 2, size / 2 + size * 0.02);
    }
    setDataUrl(canvas.toDataURL("image/png"));
  }, [bg, fg, image, mode, shape, text]);

  useEffect(draw, [draw]);

  const loadImage = async (file?: File | null) => {
    if (!file || !file.type.startsWith("image/")) return;
    const { image: loaded } = await readImage(file);
    setImage(loaded);
    setMode("image");
  };

  const download = async (size: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const out = document.createElement("canvas");
    out.width = size;
    out.height = size;
    const ctx = out.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(canvas, 0, 0, size, size);
    const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"));
    if (!blob) return;
    downloadBlob(`favicon-${size}x${size}.png`, blob);
    toast(`Favicon ${size}px downloaded`);
  };

  return (
    <div className="crt-grid-2">
      <div className="crt-stack">
        <div className="crt-favicon-stage">
          <canvas ref={canvasRef} className="crt-favicon-canvas" aria-label="Favicon preview" />
        </div>
        <div className="crt-favicon-sizes">
          {[16, 32, 180, 512].map((size) => (
            <div key={size} className="crt-favicon-size">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={dataUrl} alt="" width={size > 64 ? 48 : size} height={size > 64 ? 48 : size} />
              <span>{size}px</span>
              <button type="button" onClick={() => void download(size)}>Download</button>
            </div>
          ))}
        </div>
      </div>

      <div className="crt-stack">
        <div className="crt-row">
          <button type="button" className={`crt-toggle${mode === "text" ? " is-on" : ""}`} onClick={() => setMode("text")}>Text</button>
          <button type="button" className={`crt-toggle${mode === "image" ? " is-on" : ""}`} onClick={() => setMode("image")}>Image</button>
          {mode === "image" && (
            <button type="button" className="eco-btn" onClick={() => fileRef.current?.click()}>
              {image ? "Change image" : "Choose image"}
            </button>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          aria-label="Choose a favicon image"
          onChange={(event) => {
            void loadImage(event.target.files?.[0]);
            event.currentTarget.value = "";
          }}
        />
        {mode === "text" && (
          <>
            <label className="crt-field">
              Letters
              <input value={text} maxLength={3} onChange={(event) => setText(event.target.value)} />
            </label>
            <div className="crt-row">
              <label className="crt-field">
                Background
                <input type="color" value={bg} onChange={(event) => setBg(event.target.value)} />
              </label>
              <label className="crt-field">
                Text colour
                <input type="color" value={fg} onChange={(event) => setFg(event.target.value)} />
              </label>
            </div>
          </>
        )}
        <label className="crt-field">
          Shape
          <select value={shape} onChange={(event) => setShape(event.target.value as typeof shape)}>
            <option value="rounded">Rounded square</option>
            <option value="circle">Circle</option>
            <option value="square">Square</option>
          </select>
        </label>
        <div className="crt-row">
          <button
            type="button"
            className="eco-btn eco-btn-primary"
            onClick={() => [16, 32, 180, 512].forEach((size) => void download(size))}
          >
            Download all sizes
          </button>
          <button type="button" className="eco-btn" onClick={() => { setText("D"); setBg("#ff6b1a"); setFg("#ffffff"); setShape("rounded"); setMode("text"); }}>Reset</button>
        </div>
        <p className="crt-note">
          Exports PNG files at 16, 32, 180 and 512 pixels. Use the 180px file for
          an Apple touch icon and the 512px file for a PWA manifest. Downloading
          all sizes triggers four separate files.
        </p>
      </div>
    </div>
  );
}

/* ============================== QR SCAN ============================== */

function ScanTool() {
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const scan = async (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Choose a QR code image.");
      return;
    }
    try {
      const { image } = await readImage(file);
      const canvas = document.createElement("canvas");
      const max = 1200;
      const ratio = Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.round(image.naturalWidth * ratio);
      canvas.height = Math.round(image.naturalHeight * ratio);
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Canvas is not available.");
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(data, canvas.width, canvas.height, { inversionAttempts: "attemptBoth" });
      if (!code || !code.data) throw new Error("No QR code found. Try a sharper, well-lit image.");
      setResult(code.data);
      setPreview(image.src);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not scan that image.");
      setResult("");
    }
  };

  const isUrl = /^https?:\/\//i.test(result);

  return (
    <div className="crt-grid-2">
      <div className="crt-stack">
        <div
          className="crt-drop"
          onClick={() => fileRef.current?.click()}
          onDragOver={(event: DragEvent<HTMLDivElement>) => event.preventDefault()}
          onDrop={(event: DragEvent<HTMLDivElement>) => {
            event.preventDefault();
            void scan(event.dataTransfer.files?.[0]);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") fileRef.current?.click();
          }}
        >
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Scanned QR source" />
          ) : (
            <div className="crt-drop-empty">
              <span>▦</span>
              <strong>Scan a QR image</strong>
              <small>Drop a screenshot or photo of a QR code</small>
            </div>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          aria-label="Choose a QR code image"
          onChange={(event) => {
            void scan(event.target.files?.[0]);
            event.currentTarget.value = "";
          }}
        />
      </div>

      <div className="crt-stack">
        {error && <div className="eco-error">{error}</div>}
        {result ? (
          <>
            <div className="crt-scan-result">
              <span className="eco-kicker">Decoded</span>
              <pre>{result}</pre>
            </div>
            <div className="crt-row">
              <button
                type="button"
                className="eco-btn eco-btn-primary"
                onClick={() => void navigator.clipboard.writeText(result)}
              >
                Copy content
              </button>
              {isUrl && (
                <a className="eco-btn" href={result} target="_blank" rel="noreferrer noopener">
                  Open link ↗
                </a>
              )}
            </div>
          </>
        ) : (
          <p className="crt-note">
            Decoding happens in your browser with jsQR. Photos of screens work
            best when the code fills the frame. The app never uploads the image.
          </p>
        )}
      </div>
    </div>
  );
}

/* ============================== SHELL ============================== */

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "image", label: "Image tools", icon: "◈" },
  { id: "palette", label: "Palette", icon: "◐" },
  { id: "gradient", label: "Gradient", icon: "▤" },
  { id: "favicon", label: "Favicon", icon: "◆" },
  { id: "scan", label: "QR scan", icon: "▦" },
];

export default function CreativeStudio() {
  const [tab, setTab] = useState<Tab>("image");

  return (
    <div className="crt">
      <div className="crt-tabs" role="tablist" aria-label="Creative studio tools">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={tab === item.id ? "is-active" : ""}
            onClick={() => setTab(item.id)}
          >
            <b>{item.icon}</b>
            {item.label}
          </button>
        ))}
      </div>

      <div className="crt-card">
        {tab === "image" && <ImageTool />}
        {tab === "palette" && <PaletteTool />}
        {tab === "gradient" && <GradientTool />}
        {tab === "favicon" && <FaviconTool />}
        {tab === "scan" && <ScanTool />}
      </div>
    </div>
  );
}
