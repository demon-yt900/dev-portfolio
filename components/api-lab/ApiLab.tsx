"use client";

import { useMemo, useState } from "react";
import { useEco } from "@/components/ecosystem/EcosystemShell";

type HeaderPair = { key: string; value: string };
type ResponseData = {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  timeMs: number;
  bytes: number;
  truncated: boolean;
  finalUrl: string;
  redirects: number;
};

const EXAMPLES = [
  {
    label: "GitHub repo",
    method: "GET",
    url: "https://api.github.com/repos/demon-yt900/dev-portfolio",
    headers: [{ key: "Accept", value: "application/vnd.github+json" }],
    body: "",
  },
  {
    label: "JSONPlaceholder",
    method: "GET",
    url: "https://jsonplaceholder.typicode.com/todos/1",
    headers: [],
    body: "",
  },
  {
    label: "httpbin POST",
    method: "POST",
    url: "https://httpbin.org/post",
    headers: [{ key: "Content-Type", value: "application/json" }],
    body: '{\n  "hello": "dev",\n  "ship": true\n}',
  },
];

const DOCS = [
  { method: "GET", path: "/repos/:owner/:repo", note: "Read a public GitHub repository." },
  { method: "GET", path: "/todos/:id", note: "JSONPlaceholder test resource." },
  { method: "POST", path: "/post", note: "httpbin echoes the request body." },
  { method: "GET", path: "/get?q=dev", note: "Inspect query parameters." },
];

export default function ApiLab() {
  const { toast } = useEco();
  const [method, setMethod] = useState("GET");
  const [url, setUrl] = useState("https://api.github.com/repos/demon-yt900/dev-portfolio");
  const [headers, setHeaders] = useState<HeaderPair[]>([
    { key: "Accept", value: "application/vnd.github+json" },
  ]);
  const [body, setBody] = useState("");
  const [response, setResponse] = useState<ResponseData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"body" | "headers" | "raw">("body");

  const prettyBody = useMemo(() => {
    if (!response) return "";
    try {
      return JSON.stringify(JSON.parse(response.body), null, 2);
    } catch {
      return response.body;
    }
  }, [response]);

  const curl = useMemo(() => {
    const lines = [`curl -X ${method} '${url}'`];
    headers.forEach((header) => {
      if (header.key.trim()) lines.push(`  -H '${header.key}: ${header.value.replace(/'/g, "'\\''")}'`);
    });
    if (body && method !== "GET" && method !== "HEAD") {
      lines.push(`  --data '${body.replace(/'/g, "'\\''")}'`);
    }
    return lines.join(" \\\n");
  }, [body, headers, method, url]);

  const send = async () => {
    setError("");
    setResponse(null);
    setBusy(true);
    const started = performance.now();
    try {
      const res = await fetch("/api/proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, method, headers, body }),
      });
      const data = (await res.json()) as ResponseData & { error?: string };
      if (!res.ok) throw new Error(data.error || `Proxy returned HTTP ${res.status}.`);
      setResponse({ ...data, timeMs: data.timeMs || Math.round(performance.now() - started) });
      setView("body");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  };

  const applyExample = (index: number) => {
    const example = EXAMPLES[index];
    setMethod(example.method);
    setUrl(example.url);
    setHeaders(example.headers);
    setBody(example.body);
    setResponse(null);
    setError("");
  };

  const statusTone =
    response?.status && response.status < 300
      ? "good"
      : response?.status && response.status < 400
      ? "warn"
      : "bad";

  return (
    <div className="api">
      <div className="api-examples">
        <span className="api-example-label">Examples</span>
        {EXAMPLES.map((example, index) => (
          <button key={example.label} type="button" onClick={() => applyExample(index)}>
            {example.label}
          </button>
        ))}
      </div>

      <div className="api-request">
        <div className="api-url-row">
          <select value={method} onChange={(event) => setMethod(event.target.value)} aria-label="HTTP method">
            {["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
          <input
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://api.example.com/endpoint"
            aria-label="Request URL"
            spellCheck={false}
          />
          <button type="button" className="eco-btn eco-btn-primary" onClick={() => void send()} disabled={busy || !url.trim()}>
            {busy ? "Sending…" : "Send ↗"}
          </button>
        </div>

        <div className="api-columns">
          <div className="api-panel">
            <div className="api-panel-head">
              <span>Headers</span>
              <button type="button" onClick={() => setHeaders((prev) => [...prev, { key: "", value: "" }])}>+ Add</button>
            </div>
            <div className="api-header-list">
              {headers.map((header, index) => (
                <div key={index} className="api-header-row">
                  <input
                    value={header.key}
                    onChange={(event) => setHeaders((prev) => prev.map((item, i) => i === index ? { ...item, key: event.target.value } : item))}
                    placeholder="Header"
                    aria-label={`Header name ${index + 1}`}
                  />
                  <input
                    value={header.value}
                    onChange={(event) => setHeaders((prev) => prev.map((item, i) => i === index ? { ...item, value: event.target.value } : item))}
                    placeholder="Value"
                    aria-label={`Header value ${index + 1}`}
                  />
                  <button type="button" onClick={() => setHeaders((prev) => prev.filter((_, i) => i !== index))} aria-label="Remove header">×</button>
                </div>
              ))}
              {headers.length === 0 && <p className="api-empty">No custom headers.</p>}
            </div>
          </div>

          <div className="api-panel">
            <div className="api-panel-head">
              <span>Request body</span>
              <span className="api-mono">{method === "GET" || method === "HEAD" ? "disabled" : "JSON / text"}</span>
            </div>
            <textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              disabled={method === "GET" || method === "HEAD"}
              placeholder={method === "GET" || method === "HEAD" ? "GET and HEAD requests do not send a body." : '{ "hello": "dev" }'}
              aria-label="Request body"
              spellCheck={false}
            />
          </div>
        </div>

        <div className="api-curl">
          <div className="api-curl-head">
            <span>cURL</span>
            <button type="button" onClick={async () => { await navigator.clipboard.writeText(curl); toast("cURL copied"); }}>Copy</button>
          </div>
          <pre>{curl}</pre>
        </div>
      </div>

      {error && <div className="eco-error">{error}</div>}

      <div className="api-response">
        <div className="api-response-head">
          <div>
            <span className="api-panel-title">Response</span>
            {response ? (
              <span className={`api-status api-status-${statusTone}`}>
                {response.status} {response.statusText}
              </span>
            ) : (
              <span className="api-mono">waiting</span>
            )}
          </div>
          {response && (
            <div className="api-response-meta">
              <span>{response.timeMs} ms</span>
              <span>{response.bytes.toLocaleString()} bytes</span>
              <span>{response.redirects} redirects</span>
              {response.truncated && <span className="api-truncated">truncated</span>}
            </div>
          )}
        </div>

        {response ? (
          <>
            <div className="api-tabs">
              {(["body", "headers", "raw"] as const).map((item) => (
                <button key={item} type="button" className={view === item ? "is-active" : ""} onClick={() => setView(item)}>
                  {item}
                </button>
              ))}
              <button
                type="button"
                className="api-copy"
                onClick={async () => {
                  await navigator.clipboard.writeText(prettyBody);
                  toast("Response copied");
                }}
              >
                Copy body
              </button>
            </div>
            {view === "body" && <pre className="api-response-body">{prettyBody || "(empty response)"}</pre>}
            {view === "headers" && (
              <div className="api-response-headers">
                {Object.entries(response.headers).map(([key, value]) => (
                  <div key={key}><b>{key}</b><code>{value}</code></div>
                ))}
              </div>
            )}
            {view === "raw" && <pre className="api-response-body">{response.body || "(empty response)"}</pre>}
          </>
        ) : (
          <div className="api-response-empty">
            <span>⇄</span>
            <p>Send a request to inspect status, headers, timing and body.</p>
          </div>
        )}
      </div>

      <div className="api-bottom">
        <div className="api-docs">
          <div className="api-panel-head"><span>Quick reference</span></div>
          {DOCS.map((doc) => (
            <div key={`${doc.method}-${doc.path}`} className="api-doc-row">
              <b className={`api-method api-method-${doc.method.toLowerCase()}`}>{doc.method}</b>
              <code>{doc.path}</code>
              <span>{doc.note}</span>
            </div>
          ))}
        </div>
        <div className="api-security">
          <span className="eco-kicker">Security</span>
          <h2>SSRF guarded.</h2>
          <p>
            The proxy rejects localhost, private IPv4/IPv6 ranges, link-local
            metadata addresses and hostnames that resolve to private space.
            Redirects are revalidated. Requests time out after 12 seconds and
            responses are capped at 512 KB.
          </p>
          <p>
            CORS is handled by the server proxy, but some targets still block
            automated clients or require authentication. Those failures are
            reported honestly.
          </p>
        </div>
      </div>
    </div>
  );
}
