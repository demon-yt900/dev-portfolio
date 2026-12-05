"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ALL_API_TOKEN_SCOPES,
  type ApiTokenAnalytics,
  type ApiTokenScope,
  type PublicApiToken,
} from "@/lib/api-tokens/types";

const SCOPE_LABELS: Record<ApiTokenScope, string> = {
  "ai:read": "ai:read — Read permitted AI models & capabilities",
  "ai:write": "ai:write — Execute permitted AI generation requests",
  "dev:read": "dev:read — Read Development Engine workspaces & jobs",
  "dev:write": "dev:write — Mutate Development Engine workspaces & jobs",
  "hosting:read": "hosting:read — Read Hosting projects, domains & usage",
  "hosting:write": "hosting:write — Deploy, approve & manage Hosting",
};

const JS_EXAMPLE = `// JavaScript / TypeScript (Node.js 18+)
const response = await fetch("https://dev91-byoai.vercel.app/api/v1/ai/info", {
  method: "GET",
  headers: {
    "Authorization": \`Bearer \${process.env.BYO_AI_TOKEN}\`,
    "Accept": "application/json",
  },
});

if (!response.ok) {
  const err = await response.json();
  throw new Error(\`BYO AI API error (\${response.status}): \${err.error}\`);
}

const data = await response.json();
console.log(data);`;

const PYTHON_EXAMPLE = `# Python 3 (requests)
import os
import requests

res = requests.get(
    "https://dev91-byoai.vercel.app/api/v1/ai/info",
    headers={
        "Authorization": f"Bearer {os.environ['BYO_AI_TOKEN']}",
        "Accept": "application/json",
    },
    timeout=15,
)
res.raise_for_status()
print(res.json())`;

export default function DeveloperDashboard() {
  const [authState, setAuthState] = useState<
    "loading" | "unauthenticated" | "ready" | "error"
  >("loading");
  const [tokens, setTokens] = useState<PublicApiToken[]>([]);
  const [analytics, setAnalytics] = useState<ApiTokenAnalytics | null>(null);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string>("");
  const [statusMsg, setStatusMsg] = useState<string>("");

  // Create form state
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<ApiTokenScope[]>(["ai:read"]);
  const [ttlDays, setTtlDays] = useState<string>("90");
  const [submitting, setSubmitting] = useState(false);

  const loadTokens = useCallback(async () => {
    setAuthState("loading");
    try {
      const res = await fetch("/api/tokens", { cache: "no-store" });
      if (res.status === 401) {
        setAuthState("unauthenticated");
        return;
      }
      if (!res.ok) {
        setAuthState("error");
        return;
      }
      const data = (await res.json()) as {
        tokens?: PublicApiToken[];
        analytics?: ApiTokenAnalytics;
      };
      setTokens(data.tokens ?? []);
      setAnalytics(data.analytics ?? null);
      setAuthState("ready");
    } catch {
      setAuthState("error");
    }
  }, []);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  function toggleScope(scope: ApiTokenScope) {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  }

  async function handleCopy(text: string, id: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(""), 2000);
    } catch {
      setStatusMsg("Clipboard copy unavailable in this browser.");
    }
  }

  async function handleCreateToken(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg("");
    setRevealedToken(null);
    setSubmitting(true);
    try {
      const parsedTtl = Number(ttlDays);
      const res = await fetch("/api/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description,
          scopes: selectedScopes,
          ttlDays:
            Number.isFinite(parsedTtl) && parsedTtl > 0 ? parsedTtl : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        plaintextToken?: string;
        error?: string;
      };
      if (!res.ok) {
        setStatusMsg(data.error || "Failed to create API token.");
        return;
      }
      setRevealedToken(data.plaintextToken ?? null);
      setName("");
      setDescription("");
      setStatusMsg("API token created. Copy it now — it will not be shown again.");
      await loadTokens();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTokenAction(
    tokenId: string,
    action: "revoke" | "regenerate"
  ) {
    setStatusMsg("");
    setRevealedToken(null);
    const res = await fetch(`/api/tokens/${tokenId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      plaintextToken?: string;
      error?: string;
    };
    if (!res.ok) {
      setStatusMsg(data.error || `Failed to ${action} token.`);
      return;
    }
    if (data.plaintextToken) {
      setRevealedToken(data.plaintextToken);
      setStatusMsg("Token regenerated. Copy the new token now — it is shown once.");
    } else {
      setStatusMsg("Token revoked.");
    }
    await loadTokens();
  }

  return (
    <main className="min-h-screen bg-white text-slate-900">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Header */}
        <header className="mb-8 flex flex-col gap-4 border-b border-orange-100 pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="inline-flex items-center rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-700">
              BYO AI Developer Platform
            </span>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              API Tokens &amp; Developer Documentation
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Generate scoped <code className="font-mono text-orange-700">byo_</code>{" "}
              API tokens for external apps with SHA-256 hashed storage, rate limits,
              and audit logs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadTokens()}
            className="inline-flex items-center justify-center rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-600"
          >
            Refresh
          </button>
        </header>

        {statusMsg ? (
          <div className="mb-6 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-900">
            {statusMsg}
          </div>
        ) : null}

        {revealedToken ? (
          <section className="mb-8 rounded-2xl border-2 border-orange-400 bg-orange-50 p-5 shadow-sm">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-bold text-orange-900">
                  One-Time API Token Reveal
                </h2>
                <p className="text-xs text-orange-800">
                  Store this token securely. BYO AI only stores a SHA-256 hash and
                  cannot display this token again.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy(revealedToken, "revealed")}
                className="rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-700"
              >
                {copiedId === "revealed" ? "Copied" : "Copy Token"}
              </button>
            </div>
            <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-xs text-orange-300">
              {revealedToken}
            </pre>
          </section>
        ) : null}

        {authState === "loading" ? (
          <div className="rounded-2xl border border-orange-100 bg-orange-50/40 p-8 text-center text-sm text-slate-600">
            Loading BYO AI Developer Dashboard...
          </div>
        ) : null}

        {authState === "unauthenticated" ? (
          <section className="mb-8 rounded-2xl border border-orange-200 bg-orange-50/60 p-6">
            <h2 className="text-lg font-semibold text-slate-900">
              Sign In Required for Token Management
            </h2>
            <p className="mt-2 text-sm text-slate-700">
              Sign in with your Google account on BYO AI to create, manage, and
              revoke personal API tokens. API documentation remains visible below.
            </p>
          </section>
        ) : null}

        {authState === "error" ? (
          <section className="mb-8 rounded-2xl border border-red-200 bg-red-50 p-6">
            <h2 className="text-lg font-semibold text-red-900">
              Token Service Unavailable
            </h2>
            <p className="mt-1 text-sm text-red-700">
              Unable to load token analytics right now. No fabricated data is shown.
            </p>
          </section>
        ) : null}

        {authState === "ready" ? (
          <div className="mb-10 space-y-8">
            {/* Analytics Summary */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
                <p className="text-xs font-medium text-slate-500">Active Tokens</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {analytics?.activeTokens ?? 0} / {analytics?.totalTokens ?? 0}
                </p>
              </div>
              <div className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
                <p className="text-xs font-medium text-slate-500">
                  Total API Requests
                </p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {analytics?.totalRequests ?? 0}
                </p>
              </div>
              <div className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
                <p className="text-xs font-medium text-slate-500">
                  Default Rate Limit
                </p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  60 req / min
                </p>
              </div>
            </section>

            {/* Create New Token */}
            <section className="rounded-2xl border border-orange-100 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-semibold text-slate-900">
                Create New API Token
              </h2>
              <form onSubmit={(e) => void handleCreateToken(e)} className="mt-4 space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Token Name
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={64}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Portfolio Production App"
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-orange-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Expiry (Days, max 365)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={ttlDays}
                      onChange={(e) => setTtlDays(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-orange-400 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Description (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Where this token will be used"
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-orange-400 focus:outline-none"
                  />
                </div>
                <div>
                  <span className="block text-xs font-semibold text-slate-700">
                    Least-Privilege Scopes
                  </span>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {ALL_API_TOKEN_SCOPES.map((scope) => (
                      <label
                        key={scope}
                        className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 p-2.5 text-xs hover:border-orange-300"
                      >
                        <input
                          type="checkbox"
                          checked={selectedScopes.includes(scope)}
                          onChange={() => toggleScope(scope)}
                          className="accent-orange-500"
                        />
                        <span>{SCOPE_LABELS[scope]}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={submitting || selectedScopes.length === 0}
                  className="rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-600 disabled:opacity-50"
                >
                  {submitting ? "Generating..." : "Generate API Token"}
                </button>
              </form>
            </section>

            {/* Token List */}
            <section className="rounded-2xl border border-orange-100 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-semibold text-slate-900">Your API Tokens</h2>
              {tokens.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">
                  No API tokens created yet.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {tokens.map((t) => (
                    <div
                      key={t.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">{t.name}</span>
                          <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                            {t.tokenHint}
                          </code>
                          {t.revokedAt ? (
                            <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">
                              Revoked
                            </span>
                          ) : (
                            <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-800">
                              Active
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                          Scopes: {t.scopes.join(", ")} • Requests: {t.requestCount} • Limit:{" "}
                          {t.rateLimitPerMin}/min
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Last used:{" "}
                          {t.lastUsedAt
                            ? new Date(t.lastUsedAt).toLocaleString()
                            : "Never"}{" "}
                          • Expires:{" "}
                          {t.expiresAt
                            ? new Date(t.expiresAt).toLocaleDateString()
                            : "No expiry"}
                        </p>
                      </div>
                      {!t.revokedAt ? (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleTokenAction(t.id, "regenerate")}
                            className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-100"
                          >
                            Regenerate
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTokenAction(t.id, "revoke")}
                            className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                          >
                            Revoke
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Recent API Activity */}
            <section className="rounded-2xl border border-orange-100 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-semibold text-slate-900">
                Recent API Activity &amp; Errors
              </h2>
              {!analytics?.recentLogs || analytics.recentLogs.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">
                  No API requests recorded yet.
                </p>
              ) : (
                <div className="mt-3 space-y-2 text-xs">
                  {analytics.recentLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2"
                    >
                      <span className="font-mono text-slate-800">
                        {log.endpoint} ({log.scopeUsed})
                      </span>
                      <span
                        className={
                          log.statusCode >= 400
                            ? "font-semibold text-red-600"
                            : "font-semibold text-emerald-700"
                        }
                      >
                        HTTP {log.statusCode}
                        {log.errorCode ? ` • ${log.errorCode}` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : null}

        {/* API Documentation */}
        <section className="space-y-6 rounded-2xl border border-orange-100 bg-white p-6 shadow-sm">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              BYO AI API Documentation
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Authenticate external apps using your <code className="font-mono">byo_</code>{" "}
              Bearer token. Never commit tokens to client-side code or Git.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 p-4 text-xs">
              <h3 className="font-semibold text-slate-900">Authentication Header</h3>
              <pre className="mt-2 overflow-x-auto rounded bg-slate-950 p-2.5 font-mono text-orange-300">
                Authorization: Bearer byo_your_token_here
              </pre>
              <h4 className="mt-3 font-semibold text-slate-900">Endpoints &amp; Scopes</h4>
              <ul className="mt-1 space-y-1 text-slate-600">
                <li>
                  <code className="font-mono">GET /api/v1/ai/info</code> — requires{" "}
                  <code className="font-mono text-orange-700">ai:read</code>
                </li>
                <li>
                  <code className="font-mono">GET /api/v1/dev/info</code> — requires{" "}
                  <code className="font-mono text-orange-700">dev:read</code>
                </li>
                <li>
                  <code className="font-mono">GET /api/v1/hosting/info</code> — requires{" "}
                  <code className="font-mono text-orange-700">hosting:read</code>
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 text-xs">
              <h3 className="font-semibold text-slate-900">
                Error Codes &amp; Rate Limits
              </h3>
              <ul className="mt-2 space-y-1 text-slate-600">
                <li>
                  <strong>401 UNAUTHORIZED / REVOKED / EXPIRED</strong>: Invalid,
                  revoked, or expired token.
                </li>
                <li>
                  <strong>403 FORBIDDEN</strong>: Token lacks required scope or
                  engine feature flag is disabled.
                </li>
                <li>
                  <strong>429 RATE_LIMITED</strong>: Exceeded per-token{" "}
                  <code className="font-mono">X-RateLimit-Limit</code>; respect{" "}
                  <code className="font-mono">Retry-After</code>.
                </li>
              </ul>
              <p className="mt-3 text-slate-600">
                Revoked tokens take effect immediately; use{" "}
                <strong>Regenerate</strong> to rotate compromised credentials.
              </p>
            </div>
          </div>

          {/* Code Snippets */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">
                  JavaScript / TypeScript Example
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy(JS_EXAMPLE, "js")}
                  className="rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {copiedId === "js" ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-xs text-slate-100">
                {JS_EXAMPLE}
              </pre>
            </div>

            <div className="rounded-xl border border-slate-200 p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">
                  Python Example
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy(PYTHON_EXAMPLE, "py")}
                  className="rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {copiedId === "py" ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-xs text-slate-100">
                {PYTHON_EXAMPLE}
              </pre>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
