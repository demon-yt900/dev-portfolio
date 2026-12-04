"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Prism from "prismjs";
import "prismjs/components/prism-markup";
import "prismjs/components/prism-css";
import "prismjs/components/prism-javascript";
import { useEco } from "@/components/ecosystem/EcosystemShell";

type Lang = "html" | "css" | "js";

type Template = {
  id: string;
  name: string;
  html: string;
  css: string;
  js: string;
};

const TEMPLATES: Template[] = [
  {
    id: "blank",
    name: "Blank canvas",
    html: '<main class="card">\n  <h1>Hello, Dev ✦</h1>\n  <p>Edit the HTML, CSS and JS, then hit Run.</p>\n  <button id="ping">Ping the console</button>\n</main>',
    css: "body {\n  margin: 0;\n  min-height: 100vh;\n  display: grid;\n  place-items: center;\n  background: #fff7ea;\n  color: #14110f;\n  font-family: system-ui, sans-serif;\n}\n\n.card {\n  width: min(420px, 90vw);\n  padding: 28px;\n  border: 3px solid #14110f;\n  border-radius: 22px;\n  box-shadow: 8px 8px 0 #14110f;\n  background: #fffdf7;\n}\n\nh1 { margin-top: 0; }\n\nbutton {\n  padding: 10px 16px;\n  border: 2px solid #14110f;\n  border-radius: 999px;\n  background: #c8f53c;\n  font: inherit;\n  font-weight: 700;\n  cursor: pointer;\n}",
    js: 'const button = document.getElementById("ping");\nbutton?.addEventListener("click", () => {\n  console.log("pong ✦", new Date().toLocaleTimeString());\n});\n\nconsole.log("Playground ready");',
  },
  {
    id: "landing",
    name: "Mini landing",
    html: '<nav><b>dev.</b><span>always dreaming</span></nav>\n<header>\n  <p class="eyebrow">Tiny landing page</p>\n  <h1>Build something <mark>people remember</mark>.</h1>\n  <p class="lead">A small layout you can bend into anything.</p>\n  <a href="#work">See the work ↓</a>\n</header>\n<section id="work">\n  <article><span>01</span><h2>Fast</h2><p>No framework required for this demo.</p></article>\n  <article><span>02</span><h2>Playful</h2><p>Colour, type and a little chaos.</p></article>\n  <article><span>03</span><h2>Yours</h2><p>Change every line.</p></article>\n</section>',
    css: "* { box-sizing: border-box; }\nbody { margin: 0; background: #fff7ea; color: #14110f; font-family: system-ui, sans-serif; }\nnav { display: flex; justify-content: space-between; padding: 18px 6vw; border-bottom: 2px solid #14110f; font-size: 13px; }\nnav b { font-size: 20px; }\nheader { max-width: 900px; margin: 0 auto; padding: 12vh 6vw 8vh; }\n.eyebrow { font-family: monospace; font-size: 11px; letter-spacing: .18em; text-transform: uppercase; color: #7c4dff; }\nh1 { max-width: 12ch; font-size: clamp(48px, 9vw, 110px); line-height: .9; letter-spacing: -.06em; }\nmark { background: #c8f53c; border: 3px solid #14110f; padding: 0 .08em; }\n.lead { max-width: 46ch; color: #5f574e; }\nheader a { display: inline-block; margin-top: 18px; color: #14110f; font-weight: 700; }\nsection { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; max-width: 900px; margin: 0 auto; padding: 0 6vw 10vh; }\narticle { padding: 18px; border: 2px solid #14110f; border-radius: 16px; background: #fffdf7; box-shadow: 4px 4px 0 #14110f; }\narticle span { font-family: monospace; color: #ff5ca8; }\narticle h2 { margin: 10px 0 4px; }\narticle p { margin: 0; font-size: 13px; color: #5f574e; }\n@media (max-width: 700px) { section { grid-template-columns: 1fr; } }",
    js: 'document.querySelectorAll("article").forEach((card, index) => {\n  card.addEventListener("click", () => {\n    card.style.background = ["#ff5ca8", "#c8f53c", "#5fd4ff"][index % 3];\n    console.log("Card", index + 1, "clicked");\n  });\n});',
  },
  {
    id: "particles",
    name: "Canvas particles",
    html: '<canvas id="sky"></canvas>\n<div class="hint">move your mouse · click to burst</div>',
    css: "html, body { margin: 0; height: 100%; overflow: hidden; background: #08070c; }\ncanvas { display: block; width: 100%; height: 100%; }\n.hint { position: fixed; left: 16px; bottom: 14px; color: #8b8299; font: 12px monospace; }",
    js: 'const canvas = document.getElementById("sky");\nconst ctx = canvas.getContext("2d");\nlet w, h, particles = [];\n\nfunction resize() {\n  w = canvas.width = innerWidth;\n  h = canvas.height = innerHeight;\n}\naddEventListener("resize", resize);\nresize();\n\nfor (let i = 0; i < 90; i++) {\n  particles.push({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - .5) * .6, vy: (Math.random() - .5) * .6, r: Math.random() * 2 + 1 });\n}\n\naddEventListener("pointerdown", (event) => {\n  for (let i = 0; i < 24; i++) {\n    particles.push({ x: event.clientX, y: event.clientY, vx: (Math.random() - .5) * 4, vy: (Math.random() - .5) * 4, r: Math.random() * 2 + 1 });\n  }\n  console.log("burst", particles.length);\n});\n\nfunction frame() {\n  ctx.fillStyle = "rgba(8, 7, 12, .18)";\n  ctx.fillRect(0, 0, w, h);\n  for (const p of particles) {\n    p.x += p.vx; p.y += p.vy;\n    if (p.x < 0 || p.x > w) p.vx *= -1;\n    if (p.y < 0 || p.y > h) p.vy *= -1;\n    ctx.fillStyle = "hsl(" + ((p.x + p.y) % 360) + " 90% 65%)";\n    ctx.beginPath();\n    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);\n    ctx.fill();\n  }\n  requestAnimationFrame(frame);\n}\nframe();',
  },
];

function buildDoc(html: string, css: string, js: string) {
  const safeJs = js.replace(/<\/script/gi, "<\\/script");
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>${css}</style>
</head>
<body>
${html}
<script>
(function () {
  const send = (type, args) => {
    try { parent.postMessage({ source: "dev-playground", type, args: args.map(String) }, "*"); } catch (error) {}
  };
  ["log", "warn", "error", "info"].forEach((type) => {
    const original = console[type];
    console[type] = (...args) => { send(type, args); original.apply(console, args); };
  });
  window.addEventListener("error", (event) => send("error", [event.message + " (line " + event.lineno + ")"]));
  window.addEventListener("unhandledrejection", (event) => send("error", ["Unhandled promise: " + event.reason]));
  try {
${safeJs}
  } catch (error) {
    send("error", [error && error.message ? error.message : String(error)]);
  }
})();
</script>
</body>
</html>`;
}

type Log = { id: number; type: string; text: string };

export default function CodePlayground() {
  const { toast } = useEco();
  const [template, setTemplate] = useState("blank");
  const initial = TEMPLATES[0];
  const [html, setHtml] = useState(initial.html);
  const [css, setCss] = useState(initial.css);
  const [js, setJs] = useState(initial.js);
  const [active, setActive] = useState<Lang>("html");
  const [doc, setDoc] = useState(() => buildDoc(initial.html, initial.css, initial.js));
  const [previewKey, setPreviewKey] = useState(0);
  const [width, setWidth] = useState<"full" | "tablet" | "phone">("full");
  const [autoRun, setAutoRun] = useState(true);
  const [logs, setLogs] = useState<Log[]>([]);
  const logId = useRef(0);
  const preRef = useRef<HTMLPreElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const first = useRef(true);

  const value = active === "html" ? html : active === "css" ? css : js;
  const setValue = active === "html" ? setHtml : active === "css" ? setCss : setJs;

  const highlighted = useMemo(() => {
    const grammar = Prism.languages[active] || Prism.languages.markup;
    try {
      return Prism.highlight(value, grammar, active);
    } catch {
      return value.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    }
  }, [active, value]);

  const run = useCallback(() => {
    setDoc(buildDoc(html, css, js));
    setPreviewKey((key) => key + 1);
    setLogs([]);
    logId.current = 0;
  }, [css, html, js]);

  /* initial run */
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!autoRun) return;
    const timer = setTimeout(run, 700);
    return () => clearTimeout(timer);
  }, [autoRun, run]);

  /* console bridge */
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { source?: string; type?: string; args?: unknown[] };
      if (!data || data.source !== "dev-playground") return;
      const text = Array.isArray(data.args) ? data.args.join(" ") : "";
      setLogs((prev) => [
        ...prev.slice(-120),
        { id: ++logId.current, type: data.type || "log", text },
      ]);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const applyTemplate = (id: string) => {
    const next = TEMPLATES.find((item) => item.id === id);
    if (!next) return;
    setTemplate(id);
    setHtml(next.html);
    setCss(next.css);
    setJs(next.js);
    setDoc(buildDoc(next.html, next.css, next.js));
    setPreviewKey((key) => key + 1);
    setLogs([]);
  };

  const download = () => {
    const file = buildDoc(html, css, js);
    const url = URL.createObjectURL(new Blob([file], { type: "text/html;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "dev-playground.html";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Single-file project downloaded");
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast(`${active.toUpperCase()} copied`);
    } catch {
      window.prompt("Copy this:", value);
    }
  };

  const previewWidth = width === "full" ? "100%" : width === "tablet" ? "768px" : "375px";

  return (
    <div className="pg">
      <div className="pg-toolbar">
        <div className="pg-toolbar-group">
          <label className="pg-select-label">
            Template
            <select value={template} onChange={(event) => applyTemplate(event.target.value)}>
              {TEMPLATES.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </label>
          <button type="button" className="pg-btn pg-btn-primary" onClick={run}>▶ Run</button>
          <label className="pg-check">
            <input type="checkbox" checked={autoRun} onChange={(event) => setAutoRun(event.target.checked)} />
            Auto-run
          </label>
        </div>
        <div className="pg-toolbar-group">
          <button type="button" className="pg-btn" onClick={copy}>Copy {active}</button>
          <button type="button" className="pg-btn" onClick={download}>Download HTML</button>
          <button
            type="button"
            className="pg-btn"
            onClick={() => {
              applyTemplate(template);
              setLogs([]);
              toast("Workspace reset");
            }}
          >
            Reset
          </button>
        </div>
      </div>

      <div className="pg-grid">
        <section className="pg-editor-card">
          <div className="pg-tabs" role="tablist" aria-label="Editor language">
            {(["html", "css", "js"] as Lang[]).map((lang) => (
              <button
                key={lang}
                type="button"
                role="tab"
                aria-selected={active === lang}
                className={active === lang ? "is-active" : ""}
                onClick={() => setActive(lang)}
              >
                {lang === "js" ? "JavaScript" : lang.toUpperCase()}
              </button>
            ))}
            <span className="pg-lines">{value.split("\n").length} lines</span>
          </div>

          <div className="pg-editor">
            <pre ref={preRef} aria-hidden="true" className="pg-highlight">
              <code dangerouslySetInnerHTML={{ __html: highlighted + "\n" }} />
            </pre>
            <textarea
              ref={textareaRef}
              className="pg-textarea"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              onScroll={(event) => {
                if (preRef.current) {
                  preRef.current.scrollTop = event.currentTarget.scrollTop;
                  preRef.current.scrollLeft = event.currentTarget.scrollLeft;
                }
              }}
              spellCheck={false}
              aria-label={`${active.toUpperCase()} editor`}
            />
          </div>
          <div className="pg-editor-foot">
            <span>Sandboxed preview · scripts run inside an isolated iframe</span>
            <span>{value.length.toLocaleString()} chars</span>
          </div>
        </section>

        <section className="pg-preview-card">
          <div className="pg-preview-head">
            <span className="pg-preview-title">Live preview</span>
            <div className="pg-widths" role="group" aria-label="Preview width">
              <button type="button" className={width === "full" ? "is-active" : ""} onClick={() => setWidth("full")}>100%</button>
              <button type="button" className={width === "tablet" ? "is-active" : ""} onClick={() => setWidth("tablet")}>768</button>
              <button type="button" className={width === "phone" ? "is-active" : ""} onClick={() => setWidth("phone")}>375</button>
            </div>
          </div>
          <div className="pg-preview-stage">
            <iframe
              key={previewKey}
              title="Sandboxed code preview"
              srcDoc={doc}
              sandbox="allow-scripts"
              style={{ width: previewWidth }}
            />
          </div>
          <div className="pg-console">
            <div className="pg-console-head">
              <span>Console <b>{logs.length}</b></span>
              <button type="button" onClick={() => setLogs([])}>Clear</button>
            </div>
            <div className="pg-console-body">
              {logs.length === 0 && <span className="pg-console-empty">Console output appears here.</span>}
              {logs.map((log) => (
                <div key={log.id} className={`pg-log ${log.type}`}>
                  <span>{log.type}</span>
                  <code>{log.text}</code>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      <div className="pg-note">
        <b>Security:</b> the preview iframe uses <code>sandbox="allow-scripts"</code> without
        same-origin access, so demo code cannot read this page, cookies or storage. It is still
        your code running in your browser — do not paste secrets into any playground.
      </div>
    </div>
  );
}
