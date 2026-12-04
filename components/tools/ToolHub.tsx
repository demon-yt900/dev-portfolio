"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useEco } from "@/components/ecosystem/EcosystemShell";
import { renderMarkdown } from "@/lib/markdown";
import {
  escapeCdata,
  escapeXmlAttr,
  escapeXmlText,
  formatJson,
  minifyJson,
  parseNumberBase,
} from "@/lib/tool-logic";

type ToolGroup = "Data" | "Encode" | "Web" | "Security" | "Text" | "Time" | "Design";

type Tool = {
  id: string;
  name: string;
  group: ToolGroup;
  icon: string;
  description: string;
  tags: string[];
};

const TOOLS: Tool[] = [
  {
    id: "json-format",
    name: "JSON Formatter",
    group: "Data",
    icon: "{ }",
    description: "Pretty-print, minify and validate JSON with clear parse errors.",
    tags: ["json", "format", "pretty", "minify"],
  },
  {
    id: "json-validate",
    name: "JSON Validator",
    group: "Data",
    icon: "✓",
    description: "Check JSON syntax and inspect the root type, keys and depth.",
    tags: ["json", "validate", "syntax"],
  },
  {
    id: "xml-format",
    name: "XML Formatter",
    group: "Data",
    icon: "</>",
    description: "Parse XML and render a readable, indented tree.",
    tags: ["xml", "format", "markup"],
  },
  {
    id: "base64",
    name: "Base64",
    group: "Encode",
    icon: "64",
    description: "Encode and decode UTF-8 text as Base64.",
    tags: ["base64", "encode", "decode", "unicode"],
  },
  {
    id: "url-codec",
    name: "URL Encoder",
    group: "Encode",
    icon: "%",
    description: "Encode or decode URI components safely.",
    tags: ["url", "uri", "encode", "decode"],
  },
  {
    id: "jwt",
    name: "JWT Decoder",
    group: "Security",
    icon: "JWT",
    description: "Decode JWT header and payload. Signatures are not verified.",
    tags: ["jwt", "token", "decode", "auth"],
  },
  {
    id: "hash",
    name: "Hash Generator",
    group: "Security",
    icon: "#",
    description: "Generate SHA-1, SHA-256, SHA-384 or SHA-512 hashes in the browser.",
    tags: ["hash", "sha", "crypto", "digest"],
  },
  {
    id: "regex",
    name: "Regex Tester",
    group: "Web",
    icon: ".*",
    description: "Test patterns, flags and capture groups against sample text.",
    tags: ["regex", "pattern", "match", "flags"],
  },
  {
    id: "uuid",
    name: "UUID Generator",
    group: "Security",
    icon: "ID",
    description: "Generate cryptographically random UUID v4 values.",
    tags: ["uuid", "guid", "random", "id"],
  },
  {
    id: "timestamp",
    name: "Timestamp Converter",
    group: "Time",
    icon: "⏱",
    description: "Convert Unix timestamps and dates in local, UTC and ISO formats.",
    tags: ["timestamp", "unix", "date", "iso"],
  },
  {
    id: "color",
    name: "Colour Converter",
    group: "Design",
    icon: "◐",
    description: "Convert between HEX, RGB and HSL with a live swatch.",
    tags: ["color", "hex", "rgb", "hsl"],
  },
  {
    id: "markdown",
    name: "Markdown Preview",
    group: "Text",
    icon: "M↓",
    description: "Write Markdown and preview safely rendered HTML.",
    tags: ["markdown", "preview", "html"],
  },
  {
    id: "html-format",
    name: "HTML Formatter",
    group: "Web",
    icon: "<>",
    description: "Indent an HTML fragment into a readable structure.",
    tags: ["html", "format", "indent"],
  },
  {
    id: "css-minify",
    name: "CSS Minifier",
    group: "Web",
    icon: "CSS",
    description: "Remove comments and unnecessary whitespace while preserving strings.",
    tags: ["css", "minify", "compress"],
  },
  {
    id: "js-minify",
    name: "JS Minifier",
    group: "Web",
    icon: "JS",
    description: "Conservative comment and blank-line removal for JavaScript.",
    tags: ["javascript", "js", "minify"],
  },
  {
    id: "entities",
    name: "HTML Entities",
    group: "Encode",
    icon: "&",
    description: "Encode or decode HTML special characters.",
    tags: ["html", "entity", "escape", "decode"],
  },
  {
    id: "number-base",
    name: "Number Base",
    group: "Data",
    icon: "01",
    description: "Convert integers between binary, octal, decimal and hexadecimal.",
    tags: ["binary", "hex", "decimal", "octal", "base"],
  },
  {
    id: "text-case",
    name: "Text Case",
    group: "Text",
    icon: "Aa",
    description: "Switch between upper, lower, title, sentence, camel, snake and kebab case.",
    tags: ["text", "case", "camel", "snake", "kebab"],
  },
  {
    id: "word-count",
    name: "Word Counter",
    group: "Text",
    icon: "¶",
    description: "Count words, characters, sentences, paragraphs and reading time.",
    tags: ["words", "count", "reading", "text"],
  },
  {
    id: "diff",
    name: "Diff Checker",
    group: "Text",
    icon: "±",
    description: "Compare two texts line by line and see additions and removals.",
    tags: ["diff", "compare", "text", "lines"],
  },
];

const GROUPS: ("All" | ToolGroup)[] = [
  "All",
  "Data",
  "Encode",
  "Web",
  "Security",
  "Text",
  "Time",
  "Design",
];

const FAV_KEY = "dev-favorites";
const RECENT_KEY = "dev-recent-tools";
const USAGE_KEY = "dev-tool-usage";

function downloadFile(name: string, content: string, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="tool-copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          window.prompt("Copy this:", value);
        }
      }}
      disabled={!value}
    >
      {copied ? "Copied ✓" : label}
    </button>
  );
}

function OutputBox({ value, label = "Output" }: { value: string; label?: string }) {
  return (
    <div className="tool-output-wrap">
      <div className="tool-output-head">
        <span>{label}</span>
        <CopyButton value={value} />
      </div>
      <pre className="tool-output">{value || "Nothing to show yet."}</pre>
    </div>
  );
}

/* ============================================================
   TOOL IMPLEMENTATIONS
   ============================================================ */

function JsonTool({ validateOnly = false }: { validateOnly?: boolean }) {
  const [input, setInput] = useState('{\n  "name": "Dev",\n  "stack": ["Next.js", "TypeScript"],\n  "available": true\n}');
  const [indent, setIndent] = useState<number | "\t">(2);
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const parse = useCallback(() => {
    try {
      const value = JSON.parse(input);
      setError("");
      const root = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
      const keys =
        value && typeof value === "object" && !Array.isArray(value)
          ? Object.keys(value).length
          : 0;
      setInfo(`Valid JSON · root: ${root}${keys ? ` · ${keys} keys` : ""}`);
      if (!validateOnly) setOutput(formatJson(input, indent));
      return value;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid JSON");
      setOutput("");
      setInfo("");
      return null;
    }
  }, [indent, input, validateOnly]);

  useEffect(() => {
    parse();
  }, [parse]);

  return (
    <div className="tool-grid-2">
      <div className="tool-stack">
        <div className="tool-field">
          <div className="tool-label-row">
            <label htmlFor="json-input">JSON input</label>
            <span>{input.length.toLocaleString()} chars</span>
          </div>
          <textarea
            id="json-input"
            className="tool-textarea"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            spellCheck={false}
          />
        </div>
        {!validateOnly && (
          <div className="tool-inline">
            <label>
              Indent
              <select
                value={indent}
                onChange={(event) =>
                  setIndent(event.target.value === "\t" ? "\t" : Number(event.target.value))
                }
              >
                <option value={2}>2 spaces</option>
                <option value={4}>4 spaces</option>
                <option value={"\t"}>1 tab</option>
              </select>
            </label>
            <button type="button" className="tool-btn" onClick={parse}>
              Format
            </button>
            <button
              type="button"
              className="tool-btn"
              onClick={() => {
                const value = parse();
                if (value !== null) setOutput(minifyJson(input));
              }}
            >
              Minify
            </button>
          </div>
        )}
      </div>
      <div className="tool-stack">
        {error ? <div className="tool-error">{error}</div> : <div className="tool-success">{info}</div>}
        {!validateOnly && <OutputBox value={output} label="Formatted JSON" />}
        {validateOnly && (
          <div className="tool-metrics">
            <div><b>{input.split("\n").length}</b><span>lines</span></div>
            <div><b>{input.length}</b><span>characters</span></div>
            <div><b>{error ? "No" : "Yes"}</b><span>valid</span></div>
          </div>
        )}
      </div>
    </div>
  );
}

function formatXml(source: string) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(source, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("XML is not well-formed.");

  const serialize = (node: Node, depth: number): string => {
    const pad = "  ".repeat(depth);
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.trim();
      return text ? `${pad}${escapeXmlText(text)}` : "";
    }
    if (node.nodeType === Node.CDATA_SECTION_NODE) {
      return `${pad}<![CDATA[${escapeCdata(node.textContent || "")}]]>`;
    }
    if (node.nodeType === Node.COMMENT_NODE) {
      const comment = (node.textContent || "").replace(/--/g, "- -");
      return `${pad}<!--${comment}-->`;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return "";

    const element = node as Element;
    const attrs = Array.from(element.attributes)
      .map((attr) => ` ${attr.name}="${escapeXmlAttr(attr.value)}"`)
      .join("");
    const children = Array.from(element.childNodes)
      .map((child) => serialize(child, depth + 1))
      .filter(Boolean);

    if (!children.length) return `${pad}<${element.tagName}${attrs} />`;
    if (children.length === 1 && element.childNodes[0]?.nodeType === Node.TEXT_NODE) {
      return `${pad}<${element.tagName}${attrs}>${escapeXmlText(
        element.textContent?.trim() || ""
      )}</${element.tagName}>`;
    }
    return `${pad}<${element.tagName}${attrs}>\n${children.join("\n")}\n${pad}</${element.tagName}>`;
  };

  return Array.from(doc.childNodes)
    .map((node) => serialize(node, 0))
    .filter(Boolean)
    .join("\n");
}

function XmlTool() {
  const [input, setInput] = useState('<note><to>Dev</to><body>Ship it</body></note>');
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  const run = () => {
    try {
      setOutput(formatXml(input));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not parse XML.");
      setOutput("");
    }
  };

  useEffect(run, []);

  return (
    <div className="tool-grid-2">
      <div className="tool-stack">
        <label className="tool-label" htmlFor="xml-input">XML input</label>
        <textarea id="xml-input" className="tool-textarea" value={input} onChange={(event) => setInput(event.target.value)} spellCheck={false} />
        <button type="button" className="tool-btn tool-btn-primary" onClick={run}>Format XML</button>
      </div>
      <div className="tool-stack">
        {error && <div className="tool-error">{error}</div>}
        <OutputBox value={output} label="Indented XML" />
      </div>
    </div>
  );
}

function Base64Tool() {
  const [input, setInput] = useState("Hello, Dev ✦");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  const encode = () => {
    try {
      const bytes = new TextEncoder().encode(input);
      let binary = "";
      bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
      setOutput(btoa(binary));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Encoding failed.");
    }
  };

  const decode = () => {
    try {
      const binary = atob(input.trim());
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      setOutput(new TextDecoder().decode(bytes));
      setError("");
    } catch {
      setError("That is not valid Base64.");
      setOutput("");
    }
  };

  return (
    <div className="tool-stack">
      <label className="tool-label" htmlFor="base64-input">Text or Base64</label>
      <textarea id="base64-input" className="tool-textarea" value={input} onChange={(event) => setInput(event.target.value)} />
      <div className="tool-inline">
        <button type="button" className="tool-btn tool-btn-primary" onClick={encode}>Encode → Base64</button>
        <button type="button" className="tool-btn" onClick={decode}>Decode ← Base64</button>
      </div>
      {error && <div className="tool-error">{error}</div>}
      <OutputBox value={output} />
    </div>
  );
}

function UrlTool() {
  const [input, setInput] = useState("https://example.com/search?q=hello world&lang=en");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  return (
    <div className="tool-stack">
      <label className="tool-label" htmlFor="url-input">Text or URL</label>
      <textarea id="url-input" className="tool-textarea" value={input} onChange={(event) => setInput(event.target.value)} />
      <div className="tool-inline">
        <button
          type="button"
          className="tool-btn tool-btn-primary"
          onClick={() => {
            try {
              setOutput(encodeURIComponent(input));
              setError("");
            } catch {
              setError("Could not encode this text.");
            }
          }}
        >
          Encode component
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={() => {
            try {
              setOutput(decodeURIComponent(input));
              setError("");
            } catch {
              setError("That string contains an invalid percent escape.");
              setOutput("");
            }
          }}
        >
          Decode component
        </button>
      </div>
      {error && <div className="tool-error">{error}</div>}
      <OutputBox value={output} />
    </div>
  );
}

function JwtTool() {
  const [token, setToken] = useState(
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJkZXYiLCJuYW1lIjoiRGV2IiwiaWF0IjoxNzAwMDAwMDAwfQ.signature"
  );
  const [error, setError] = useState("");
  const [header, setHeader] = useState("");
  const [payload, setPayload] = useState("");
  const [meta, setMeta] = useState("");

  const decodePart = (part: string) => {
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  };

  const run = () => {
    try {
      const parts = token.trim().split(".");
      if (parts.length < 2) throw new Error("A JWT needs at least header and payload segments.");
      const head = decodePart(parts[0]);
      const body = decodePart(parts[1]);
      setHeader(JSON.stringify(head, null, 2));
      setPayload(JSON.stringify(body, null, 2));
      const notes: string[] = [];
      if (typeof body.exp === "number") {
        const expired = body.exp * 1000 < Date.now();
        notes.push(`exp: ${new Date(body.exp * 1000).toLocaleString()} (${expired ? "expired" : "valid time window"})`);
      }
      if (typeof body.iat === "number") notes.push(`iat: ${new Date(body.iat * 1000).toLocaleString()}`);
      notes.push("Signature is not verified in the browser.");
      setMeta(notes.join(" · "));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not decode this token.");
      setHeader("");
      setPayload("");
      setMeta("");
    }
  };

  useEffect(run, []);

  return (
    <div className="tool-stack">
      <label className="tool-label" htmlFor="jwt-input">JWT</label>
      <textarea id="jwt-input" className="tool-textarea" value={token} onChange={(event) => setToken(event.target.value)} spellCheck={false} />
      <button type="button" className="tool-btn tool-btn-primary" onClick={run}>Decode token</button>
      {error && <div className="tool-error">{error}</div>}
      {meta && <div className="tool-note">{meta}</div>}
      <div className="tool-grid-2">
        <OutputBox value={header} label="Header" />
        <OutputBox value={payload} label="Payload" />
      </div>
    </div>
  );
}

function HashTool() {
  const [input, setInput] = useState("always dream beyond your means");
  const [algorithm, setAlgorithm] = useState("SHA-256");
  const [output, setOutput] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    setOutput("");
    try {
      const data = new TextEncoder().encode(input);
      const digest = await crypto.subtle.digest(algorithm, data);
      setOutput(
        Array.from(new Uint8Array(digest))
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("")
      );
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void run();
    // Recompute when the algorithm changes so the label and digest never disagree.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [algorithm]);

  return (
    <div className="tool-stack">
      <label className="tool-label" htmlFor="hash-input">Text</label>
      <textarea id="hash-input" className="tool-textarea" value={input} onChange={(event) => setInput(event.target.value)} />
      <div className="tool-inline">
        <label>
          Algorithm
          <select value={algorithm} onChange={(event) => setAlgorithm(event.target.value)}>
            <option>SHA-1</option>
            <option>SHA-256</option>
            <option>SHA-384</option>
            <option>SHA-512</option>
          </select>
        </label>
        <button type="button" className="tool-btn tool-btn-primary" onClick={() => void run()} disabled={busy}>
          {busy ? "Hashing…" : "Generate hash"}
        </button>
      </div>
      <OutputBox value={output} label={`${algorithm} digest`} />
    </div>
  );
}

function RegexTool() {
  const [pattern, setPattern] = useState("\\b(\\w+)@(\\w+\\.\\w+)\\b");
  const [flags, setFlags] = useState("g");
  const [text, setText] = useState("dev@example.com\nhello@dev.io\nnot an email");
  const [error, setError] = useState("");
  const [matches, setMatches] = useState<{ index: number; value: string; groups: string[] }[]>([]);

  const run = () => {
    try {
      const regex = new RegExp(pattern, flags);
      const found: { index: number; value: string; groups: string[] }[] = [];
      if (regex.global) {
        let match: RegExpExecArray | null;
        let guard = 0;
        while ((match = regex.exec(text)) && guard < 1000) {
          found.push({ index: match.index, value: match[0], groups: match.slice(1) });
          if (match[0] === "") regex.lastIndex++;
          guard++;
        }
      } else {
        const match = regex.exec(text);
        if (match) found.push({ index: match.index, value: match[0], groups: match.slice(1) });
      }
      setMatches(found);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid regular expression.");
      setMatches([]);
    }
  };

  useEffect(run, []);

  return (
    <div className="tool-stack">
      <div className="tool-grid-2">
        <div className="tool-field">
          <label className="tool-label" htmlFor="regex-pattern">Pattern</label>
          <input id="regex-pattern" className="tool-input" value={pattern} onChange={(event) => setPattern(event.target.value)} spellCheck={false} />
        </div>
        <div className="tool-field">
          <label className="tool-label" htmlFor="regex-flags">Flags</label>
          <input id="regex-flags" className="tool-input" value={flags} onChange={(event) => setFlags(event.target.value)} spellCheck={false} />
        </div>
      </div>
      <label className="tool-label" htmlFor="regex-text">Test text</label>
      <textarea id="regex-text" className="tool-textarea" value={text} onChange={(event) => setText(event.target.value)} />
      <button type="button" className="tool-btn tool-btn-primary" onClick={run}>Run pattern</button>
      {error && <div className="tool-error">{error}</div>}
      <div className="tool-regex-summary">
        <b>{matches.length}</b> match{matches.length === 1 ? "" : "es"}
      </div>
      <div className="tool-match-list">
        {matches.map((match, index) => (
          <div className="tool-match" key={`${match.index}-${index}`}>
            <span>#{index + 1}</span>
            <code>{match.value || "(empty)"}</code>
            <em>at {match.index}</em>
            {match.groups.length > 0 && <small>groups: {match.groups.join(" · ")}</small>}
          </div>
        ))}
        {!matches.length && !error && <p className="tool-empty">No matches.</p>}
      </div>
    </div>
  );
}

function UuidTool() {
  const [count, setCount] = useState(5);
  const [upper, setUpper] = useState(false);
  const [noDash, setNoDash] = useState(false);
  const [values, setValues] = useState<string[]>([]);

  const generate = () => {
    const next = Array.from({ length: Math.max(1, Math.min(50, count)) }, () => {
      let id = crypto.randomUUID();
      if (noDash) id = id.replace(/-/g, "");
      if (upper) id = id.toUpperCase();
      return id;
    });
    setValues(next);
  };

  useEffect(generate, []);

  return (
    <div className="tool-stack">
      <div className="tool-inline">
        <label>
          Count
          <input type="number" min={1} max={50} value={count} onChange={(event) => setCount(Number(event.target.value))} />
        </label>
        <label className="tool-check"><input type="checkbox" checked={upper} onChange={(event) => setUpper(event.target.checked)} /> Uppercase</label>
        <label className="tool-check"><input type="checkbox" checked={noDash} onChange={(event) => setNoDash(event.target.checked)} /> No dashes</label>
        <button type="button" className="tool-btn tool-btn-primary" onClick={generate}>Generate</button>
      </div>
      <OutputBox value={values.join("\n")} label={`${values.length} UUID v4`} />
    </div>
  );
}

function TimestampTool() {
  const [value, setValue] = useState(String(Math.floor(Date.now() / 1000)));
  const [error, setError] = useState("");
  const [rows, setRows] = useState<{ label: string; value: string }[]>([]);

  const convert = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setRows([]);
      setError("");
      return;
    }
    let date: Date;
    if (/^-?\d+$/.test(trimmed)) {
      const numeric = Number(trimmed);
      date = new Date(Math.abs(numeric) < 1e12 ? numeric * 1000 : numeric);
    } else {
      date = new Date(trimmed);
    }
    if (Number.isNaN(date.getTime())) {
      setError("Could not parse that timestamp or date.");
      setRows([]);
      return;
    }
    setError("");
    setRows([
      { label: "Unix seconds", value: String(Math.floor(date.getTime() / 1000)) },
      { label: "Unix milliseconds", value: String(date.getTime()) },
      { label: "ISO 8601", value: date.toISOString() },
      { label: "Local", value: date.toLocaleString() },
      { label: "UTC", value: date.toUTCString() },
    ]);
  };

  useEffect(() => convert(value), []);

  return (
    <div className="tool-stack">
      <label className="tool-label" htmlFor="timestamp-input">Unix timestamp or date string</label>
      <div className="tool-inline">
        <input id="timestamp-input" className="tool-input" value={value} onChange={(event) => setValue(event.target.value)} />
        <button type="button" className="tool-btn tool-btn-primary" onClick={() => convert(value)}>Convert</button>
        <button type="button" className="tool-btn" onClick={() => { const now = String(Math.floor(Date.now() / 1000)); setValue(now); convert(now); }}>Now</button>
      </div>
      {error && <div className="tool-error">{error}</div>}
      <div className="tool-table">
        {rows.map((row) => (
          <div key={row.label}><b>{row.label}</b><code>{row.value}</code><CopyButton value={row.value} label="Copy" /></div>
        ))}
      </div>
    </div>
  );
}

function parseColor(input: string): { r: number; g: number; b: number } | null {
  const value = input.trim().toLowerCase();
  const hex = value.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const raw = hex[1].length === 3 ? hex[1].split("").map((char) => char + char).join("") : hex[1];
    return {
      r: parseInt(raw.slice(0, 2), 16),
      g: parseInt(raw.slice(2, 4), 16),
      b: parseInt(raw.slice(4, 6), 16),
    };
  }
  const rgb = value.match(/^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/);
  if (rgb) {
    return { r: Math.min(255, Number(rgb[1])), g: Math.min(255, Number(rgb[2])), b: Math.min(255, Number(rgb[3])) };
  }
  const hsl = value.match(/^hsla?\(\s*(\d{1,3})[\s,]+(\d{1,3})%[\s,]+(\d{1,3})%/);
  if (hsl) {
    const h = Number(hsl[1]) / 360;
    const s = Number(hsl[2]) / 100;
    const l = Number(hsl[3]) / 100;
    if (s === 0) {
      const v = Math.round(l * 255);
      return { r: v, g: v, b: v };
    }
    const hue2rgb = (p: number, q: number, t: number) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return {
      r: Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
      g: Math.round(hue2rgb(p, q, h) * 255),
      b: Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
    };
  }
  return null;
}

function rgbToHsl(r: number, g: number, b: number) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = (gn - bn) / d + (gn < bn ? 6 : 0); break;
      case gn: h = (bn - rn) / d + 2; break;
      default: h = (rn - gn) / d + 4;
    }
    h /= 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function ColorTool() {
  const [input, setInput] = useState("#ff6b1a");
  const parsed = parseColor(input);
  const hex = parsed
    ? `#${[parsed.r, parsed.g, parsed.b].map((value) => value.toString(16).padStart(2, "0")).join("")}`
    : "";
  const hsl = parsed ? rgbToHsl(parsed.r, parsed.g, parsed.b) : null;

  return (
    <div className="tool-stack">
      <div className="tool-inline">
        <label className="tool-label" htmlFor="color-input">HEX, RGB or HSL</label>
        <input id="color-input" className="tool-input" value={input} onChange={(event) => setInput(event.target.value)} />
        <input type="color" aria-label="Pick a colour" value={hex || "#ff6b1a"} onChange={(event) => setInput(event.target.value)} />
      </div>
      {!parsed ? (
        <div className="tool-error">Use #ff6b1a, rgb(255, 107, 26) or hsl(21, 100%, 55%).</div>
      ) : (
        <>
          <div className="tool-color-swatch" style={{ background: hex }} />
          <div className="tool-table">
            <div><b>HEX</b><code>{hex}</code><CopyButton value={hex} /></div>
            <div><b>RGB</b><code>rgb({parsed.r}, {parsed.g}, {parsed.b})</code><CopyButton value={`rgb(${parsed.r}, ${parsed.g}, ${parsed.b})`} /></div>
            <div><b>HSL</b><code>hsl({hsl?.h}, {hsl?.s}%, {hsl?.l}%)</code><CopyButton value={`hsl(${hsl?.h}, ${hsl?.s}%, ${hsl?.l}%)`} /></div>
            <div><b>CSS</b><code>{`color: ${hex};`}</code><CopyButton value={`color: ${hex};`} /></div>
          </div>
        </>
      )}
    </div>
  );
}

function MarkdownTool() {
  const [input, setInput] = useState("# Hello, Dev\n\nThis is **safe** Markdown with `inline code` and a [link](https://example.com).\n\n- local rendering\n- no raw HTML injection\n\n```js\nconsole.log(\"ship it\");\n```");
  return (
    <div className="tool-grid-2">
      <div className="tool-stack">
        <label className="tool-label" htmlFor="markdown-input">Markdown</label>
        <textarea id="markdown-input" className="tool-textarea tool-textarea-tall" value={input} onChange={(event) => setInput(event.target.value)} spellCheck={false} />
      </div>
      <div className="tool-stack">
        <span className="tool-label">Preview</span>
        <div className="tool-markdown" dangerouslySetInnerHTML={{ __html: renderMarkdown(input) }} />
      </div>
    </div>
  );
}

function formatHtml(source: string) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(source, "text/html");
  const root = doc.body;

  const walk = (node: Node, depth: number): string => {
    const pad = "  ".repeat(depth);
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.trim();
      return text ? `${pad}${text}` : "";
    }
    if (node.nodeType === Node.COMMENT_NODE) return `${pad}<!--${node.textContent}-->`;
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const element = node as Element;
    const attrs = Array.from(element.attributes)
      .map((attr) => ` ${attr.name}="${attr.value}"`)
      .join("");
    const voidTags = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
    if (voidTags.has(element.tagName.toLowerCase())) return `${pad}<${element.tagName.toLowerCase()}${attrs} />`;
    const children = Array.from(element.childNodes).map((child) => walk(child, depth + 1)).filter(Boolean);
    if (!children.length) return `${pad}<${element.tagName.toLowerCase()}${attrs}></${element.tagName.toLowerCase()}>`;
    if (children.length === 1 && element.childNodes[0]?.nodeType === Node.TEXT_NODE) {
      return `${pad}<${element.tagName.toLowerCase()}${attrs}>${element.textContent?.trim()}</${element.tagName.toLowerCase()}>`;
    }
    return `${pad}<${element.tagName.toLowerCase()}${attrs}>\n${children.join("\n")}\n${pad}</${element.tagName.toLowerCase()}>`;
  };

  return Array.from(root.childNodes).map((node) => walk(node, 0)).filter(Boolean).join("\n");
}

function HtmlFormatTool() {
  const [input, setInput] = useState('<section class="card"><h2>Hello</h2><p>Ship <strong>it</strong>.</p></section>');
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  const run = () => {
    try {
      setOutput(formatHtml(input));
      setError("");
    } catch {
      setError("Could not parse that HTML.");
    }
  };

  useEffect(run, []);

  return (
    <div className="tool-grid-2">
      <div className="tool-stack">
        <label className="tool-label" htmlFor="html-input">HTML fragment</label>
        <textarea id="html-input" className="tool-textarea" value={input} onChange={(event) => setInput(event.target.value)} spellCheck={false} />
        <button type="button" className="tool-btn tool-btn-primary" onClick={run}>Format HTML</button>
      </div>
      <div className="tool-stack">
        {error && <div className="tool-error">{error}</div>}
        <OutputBox value={output} label="Formatted HTML" />
      </div>
    </div>
  );
}

function minifyCss(source: string) {
  let out = "";
  let quote: string | null = null;
  let inComment = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    const next = source[i + 1];
    if (inComment) {
      if (char === "*" && next === "/") {
        inComment = false;
        i++;
      }
      continue;
    }
    if (!quote && char === "/" && next === "*") {
      inComment = true;
      i++;
      continue;
    }
    if (quote) {
      out += char;
      if (char === "\\") {
        out += next || "";
        i++;
      } else if (char === quote) {
        quote = null;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      out += char;
      continue;
    }
    if (/\s/.test(char)) {
      if (out && !/[\s{}:;,>+~]$/.test(out)) out += " ";
      continue;
    }
    if (/[{}:;,>+~]/.test(char)) {
      out = out.replace(/\s+$/, "");
      out += char;
      continue;
    }
    out += char;
  }
  return out.replace(/\s*([{}:;,>+~])\s*/g, "$1").trim();
}

function CssTool() {
  const [input, setInput] = useState(".card {\n  color: #fff;\n  padding: 20px;\n}\n\n.card:hover {\n  transform: translateY(-2px);\n}");
  const [output, setOutput] = useState("");

  return (
    <div className="tool-grid-2">
      <div className="tool-stack">
        <label className="tool-label" htmlFor="css-input">CSS</label>
        <textarea id="css-input" className="tool-textarea tool-textarea-tall" value={input} onChange={(event) => setInput(event.target.value)} spellCheck={false} />
        <button type="button" className="tool-btn tool-btn-primary" onClick={() => setOutput(minifyCss(input))}>Minify CSS</button>
      </div>
      <OutputBox value={output} label={`Minified CSS · ${output.length} chars`} />
    </div>
  );
}

function minifyJs(source: string) {
  let out = "";
  let quote: string | null = null;
  let inLine = false;
  let inBlock = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    const next = source[i + 1];
    if (inLine) {
      if (char === "\n") {
        inLine = false;
        out += "\n";
      }
      continue;
    }
    if (inBlock) {
      if (char === "*" && next === "/") {
        inBlock = false;
        i++;
      }
      continue;
    }
    if (quote) {
      out += char;
      if (char === "\\") {
        out += next || "";
        i++;
      } else if (char === quote) {
        quote = null;
      }
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      out += char;
      continue;
    }
    if (char === "/" && next === "/") {
      inLine = true;
      i++;
      continue;
    }
    if (char === "/" && next === "*") {
      inBlock = true;
      i++;
      continue;
    }
    out += char;
  }
  return out
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

function JsTool() {
  const [input, setInput] = useState('// comment\nfunction hello(name) {\n  const message = "Hello, " + name;\n  return message;\n}\n\nconsole.log(hello("Dev"));');
  const [output, setOutput] = useState("");
  return (
    <div className="tool-grid-2">
      <div className="tool-stack">
        <label className="tool-label" htmlFor="js-input">JavaScript</label>
        <textarea id="js-input" className="tool-textarea tool-textarea-tall" value={input} onChange={(event) => setInput(event.target.value)} spellCheck={false} />
        <div className="tool-note">Conservative minifier: removes comments, blank lines and indentation. It does not rename variables or guarantee byte-level minification.</div>
        <button type="button" className="tool-btn tool-btn-primary" onClick={() => setOutput(minifyJs(input))}>Reduce whitespace</button>
      </div>
      <OutputBox value={output} label={`Reduced JS · ${output.length} chars`} />
    </div>
  );
}

function EntitiesTool() {
  const [input, setInput] = useState('<p class="hello">Dev & friends</p>');
  const [output, setOutput] = useState("");
  const [mode, setMode] = useState<"encode" | "decode">("encode");

  const run = () => {
    if (mode === "encode") {
      setOutput(
        input
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
          .replace(/'/g, "&#39;")
      );
    } else {
      const parser = new DOMParser();
      const doc = parser.parseFromString(input, "text/html");
      setOutput(doc.documentElement.textContent || "");
    }
  };

  return (
    <div className="tool-stack">
      <label className="tool-label" htmlFor="entities-input">HTML text</label>
      <textarea id="entities-input" className="tool-textarea" value={input} onChange={(event) => setInput(event.target.value)} />
      <div className="tool-inline">
        <button type="button" className={`tool-btn${mode === "encode" ? " tool-btn-primary" : ""}`} onClick={() => setMode("encode")}>Encode</button>
        <button type="button" className={`tool-btn${mode === "decode" ? " tool-btn-primary" : ""}`} onClick={() => setMode("decode")}>Decode</button>
        <button type="button" className="tool-btn" onClick={run}>Run</button>
      </div>
      <OutputBox value={output} />
    </div>
  );
}

function NumberBaseTool() {
  const [input, setInput] = useState("255");
  const [from, setFrom] = useState(10);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<{ label: string; value: string }[]>([]);

  const run = () => {
    try {
      const parsed = parseNumberBase(input, from);
      setRows([
        { label: "Binary", value: parsed.Binary },
        { label: "Octal", value: parsed.Octal },
        { label: "Decimal", value: parsed.Decimal },
        { label: "Hexadecimal", value: parsed.Hexadecimal },
      ]);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid number.");
      setRows([]);
    }
  };

  useEffect(run, []);

  return (
    <div className="tool-stack">
      <div className="tool-inline">
        <input className="tool-input" value={input} onChange={(event) => setInput(event.target.value)} aria-label="Number" />
        <label>
          Base
          <select value={from} onChange={(event) => setFrom(Number(event.target.value))}>
            <option value={2}>Binary (2)</option>
            <option value={8}>Octal (8)</option>
            <option value={10}>Decimal (10)</option>
            <option value={16}>Hex (16)</option>
          </select>
        </label>
        <button type="button" className="tool-btn tool-btn-primary" onClick={run}>Convert</button>
      </div>
      {error && <div className="tool-error">{error}</div>}
      <div className="tool-table">
        {rows.map((row) => (
          <div key={row.label}><b>{row.label}</b><code>{row.value}</code><CopyButton value={row.value} /></div>
        ))}
      </div>
    </div>
  );
}

function wordsOf(value: string) {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function TextCaseTool() {
  const [input, setInput] = useState("always dream beyond your means");
  const [output, setOutput] = useState("");

  const actions: { label: string; run: (value: string) => string }[] = [
    { label: "UPPER", run: (value) => value.toUpperCase() },
    { label: "lower", run: (value) => value.toLowerCase() },
    { label: "Title Case", run: (value) => wordsOf(value).map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(" ") },
    { label: "Sentence case", run: (value) => value.charAt(0).toUpperCase() + value.slice(1).toLowerCase() },
    { label: "camelCase", run: (value) => wordsOf(value).map((word, index) => index === 0 ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join("") },
    { label: "PascalCase", run: (value) => wordsOf(value).map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join("") },
    { label: "snake_case", run: (value) => wordsOf(value).map((word) => word.toLowerCase()).join("_") },
    { label: "kebab-case", run: (value) => wordsOf(value).map((word) => word.toLowerCase()).join("-") },
    { label: "CONSTANT_CASE", run: (value) => wordsOf(value).map((word) => word.toUpperCase()).join("_") },
  ];

  return (
    <div className="tool-stack">
      <label className="tool-label" htmlFor="case-input">Text</label>
      <textarea id="case-input" className="tool-textarea" value={input} onChange={(event) => setInput(event.target.value)} />
      <div className="tool-chip-row">
        {actions.map((action) => (
          <button key={action.label} type="button" className="tool-chip" onClick={() => setOutput(action.run(input))}>
            {action.label}
          </button>
        ))}
      </div>
      <OutputBox value={output} />
    </div>
  );
}

function WordCountTool() {
  const [input, setInput] = useState("Always dream beyond your means.\n\nBuild the thing. Then make it feel alive.");
  const words = input.trim() ? input.trim().split(/\s+/) : [];
  const sentences = input.split(/[.!?]+/).filter((part) => part.trim()).length;
  const paragraphs = input.split(/\n\s*\n/).filter((part) => part.trim()).length;

  return (
    <div className="tool-stack">
      <label className="tool-label" htmlFor="word-input">Text</label>
      <textarea id="word-input" className="tool-textarea tool-textarea-tall" value={input} onChange={(event) => setInput(event.target.value)} />
      <div className="tool-metrics tool-metrics-wide">
        <div><b>{words.length}</b><span>words</span></div>
        <div><b>{input.length}</b><span>characters</span></div>
        <div><b>{input.replace(/\s/g, "").length}</b><span>no spaces</span></div>
        <div><b>{sentences}</b><span>sentences</span></div>
        <div><b>{paragraphs}</b><span>paragraphs</span></div>
        <div><b>{Math.max(1, Math.ceil(words.length / 210))}m</b><span>read time</span></div>
      </div>
    </div>
  );
}

function diffLines(a: string, b: string) {
  const left = a.split("\n");
  const right = b.split("\n");
  const rows: { type: "same" | "add" | "remove"; text: string }[] = [];
  const matrix = Array.from({ length: left.length + 1 }, () => new Array(right.length + 1).fill(0));
  for (let i = left.length - 1; i >= 0; i--) {
    for (let j = right.length - 1; j >= 0; j--) {
      matrix[i][j] = left[i] === right[j] ? matrix[i + 1][j + 1] + 1 : Math.max(matrix[i + 1][j], matrix[i][j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      rows.push({ type: "same", text: left[i] });
      i++;
      j++;
    } else if (matrix[i + 1][j] >= matrix[i][j + 1]) {
      rows.push({ type: "remove", text: left[i] });
      i++;
    } else {
      rows.push({ type: "add", text: right[j] });
      j++;
    }
  }
  while (i < left.length) rows.push({ type: "remove", text: left[i++] });
  while (j < right.length) rows.push({ type: "add", text: right[j++] });
  return rows;
}

function DiffTool() {
  const [left, setLeft] = useState("const name = \"Dev\";\nconsole.log(name);\n// old line");
  const [right, setRight] = useState("const name = \"Dev\";\nconsole.log(`Hello, ${name}`);\n// new line");
  const rows = useMemo(() => diffLines(left, right), [left, right]);
  const additions = rows.filter((row) => row.type === "add").length;
  const removals = rows.filter((row) => row.type === "remove").length;

  return (
    <div className="tool-stack">
      <div className="tool-grid-2">
        <div className="tool-field">
          <label className="tool-label" htmlFor="diff-left">Original</label>
          <textarea id="diff-left" className="tool-textarea" value={left} onChange={(event) => setLeft(event.target.value)} spellCheck={false} />
        </div>
        <div className="tool-field">
          <label className="tool-label" htmlFor="diff-right">Changed</label>
          <textarea id="diff-right" className="tool-textarea" value={right} onChange={(event) => setRight(event.target.value)} spellCheck={false} />
        </div>
      </div>
      <div className="tool-diff-summary"><span className="add">+{additions}</span><span className="remove">-{removals}</span></div>
      <div className="tool-diff">
        {rows.map((row, index) => (
          <div key={index} className={`tool-diff-row ${row.type}`}>
            <span>{row.type === "add" ? "+" : row.type === "remove" ? "-" : " "}</span>
            <code>{row.text || " "}</code>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ============================================================
   HUB
   ============================================================ */

export default function ToolHub() {
  const { toast } = useEco();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<"All" | ToolGroup>("All");
  const [active, setActive] = useState("json-format");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [usage, setUsage] = useState<Record<string, number>>({});
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    try {
      setFavorites(JSON.parse(localStorage.getItem(FAV_KEY) || "[]"));
      setRecent(JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"));
      setUsage(JSON.parse(localStorage.getItem(USAGE_KEY) || "{}"));
      const hash = window.location.hash.replace("#", "");
      if (TOOLS.some((tool) => tool.id === hash)) setActive(hash);
    } catch {
      /* ignore corrupt storage */
    }
  }, []);

  const openTool = useCallback((id: string) => {
    setActive(id);
    setRecent((prev) => {
      const next = [id, ...prev.filter((item) => item !== id)].slice(0, 6);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
    setUsage((prev) => {
      const next = { ...prev, [id]: (prev[id] || 0) + 1 };
      try {
        localStorage.setItem(USAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      window.dispatchEvent(new CustomEvent("dev:tool-used", { detail: id }));
      return next;
    });
    window.history.replaceState(null, "", `#${id}`);
  }, []);

  const toggleFavorite = (id: string) => {
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      try {
        localStorage.setItem(FAV_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const filtered = TOOLS.filter((tool) => {
    const haystack = `${tool.name} ${tool.description} ${tool.tags.join(" ")}`.toLowerCase();
    return (group === "All" || tool.group === group) && haystack.includes(query.trim().toLowerCase());
  });

  const activeTool = TOOLS.find((tool) => tool.id === active) || TOOLS[0];
  const favoriteTools = favorites.map((id) => TOOLS.find((tool) => tool.id === id)).filter(Boolean) as Tool[];
  const recentTools = recent.map((id) => TOOLS.find((tool) => tool.id === id)).filter(Boolean) as Tool[];

  const render = () => {
    switch (activeTool.id) {
      case "json-format": return <JsonTool />;
      case "json-validate": return <JsonTool validateOnly />;
      case "xml-format": return <XmlTool />;
      case "base64": return <Base64Tool />;
      case "url-codec": return <UrlTool />;
      case "jwt": return <JwtTool />;
      case "hash": return <HashTool />;
      case "regex": return <RegexTool />;
      case "uuid": return <UuidTool />;
      case "timestamp": return <TimestampTool />;
      case "color": return <ColorTool />;
      case "markdown": return <MarkdownTool />;
      case "html-format": return <HtmlFormatTool />;
      case "css-minify": return <CssTool />;
      case "js-minify": return <JsTool />;
      case "entities": return <EntitiesTool />;
      case "number-base": return <NumberBaseTool />;
      case "text-case": return <TextCaseTool />;
      case "word-count": return <WordCountTool />;
      case "diff": return <DiffTool />;
      default: return <JsonTool />;
    }
  };

  return (
    <div className="tool-hub">
      <aside className="tool-sidebar">
        <div className="tool-search">
          <span aria-hidden="true">⌕</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search 20 tools…" aria-label="Search tools" />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search">×</button>}
        </div>

        <div className="tool-groups" role="group" aria-label="Filter by category">
          {GROUPS.map((item) => (
            <button key={item} type="button" className={group === item ? "is-active" : ""} onClick={() => setGroup(item)}>
              {item}
            </button>
          ))}
        </div>

        {favoriteTools.length > 0 && (
          <div className="tool-side-section">
            <span className="tool-side-label">Favourites</span>
            {favoriteTools.map((tool) => (
              <button key={tool.id} type="button" className={`tool-side-item${active === tool.id ? " is-active" : ""}`} onClick={() => openTool(tool.id)}>
                <b>{tool.icon}</b><span>{tool.name}</span>
              </button>
            ))}
          </div>
        )}

        {recentTools.length > 0 && (
          <div className="tool-side-section">
            <span className="tool-side-label">Recent</span>
            {recentTools.map((tool) => (
              <button key={tool.id} type="button" className={`tool-side-item${active === tool.id ? " is-active" : ""}`} onClick={() => openTool(tool.id)}>
                <b>{tool.icon}</b><span>{tool.name}</span>
              </button>
            ))}
          </div>
        )}

        <div className="tool-side-section">
          <span className="tool-side-label">{group === "All" ? "All tools" : group}</span>
          {filtered.map((tool) => (
            <button key={tool.id} type="button" className={`tool-side-item${active === tool.id ? " is-active" : ""}`} onClick={() => openTool(tool.id)}>
              <b>{tool.icon}</b>
              <span>{tool.name}</span>
              {usage[tool.id] ? <em>{usage[tool.id]}</em> : null}
            </button>
          ))}
          {!filtered.length && <p className="tool-side-empty">No tool matches “{query}”.</p>}
        </div>
      </aside>

      <section className="tool-main">
        <header className="tool-main-head">
          <div className="tool-main-title">
            <span className="tool-main-icon">{activeTool.icon}</span>
            <div>
              <span className="tool-main-group">{activeTool.group}</span>
              <h2>{activeTool.name}</h2>
              <p>{activeTool.description}</p>
            </div>
          </div>
          <button
            type="button"
            className={`tool-fav${favorites.includes(activeTool.id) ? " is-on" : ""}`}
            onClick={() => {
              toggleFavorite(activeTool.id);
              toast(favorites.includes(activeTool.id) ? "Removed from favourites" : "Added to favourites");
            }}
            aria-pressed={favorites.includes(activeTool.id)}
          >
            {favorites.includes(activeTool.id) ? "★ Saved" : "☆ Save"}
          </button>
        </header>

        <div className="tool-main-body">{render()}</div>

        <footer className="tool-main-foot">
          <span>Runs locally · no upload · no tracking</span>
          <span>Hash: <code>{activeTool.id}</code></span>
        </footer>
      </section>
    </div>
  );
}
