"use client";

import React, { useCallback, useEffect, useState } from "react";
import type {
  DeploymentJob,
  DeploymentLogEntry,
  DomainRecord,
  HostingProject,
  HostingQuota,
  HostingUsage,
  PublicProviderConnection,
} from "@/lib/hosting/types";

type StatusState =
  | { kind: "loading" }
  | { kind: "disabled"; message: string }
  | { kind: "unauthenticated" }
  | { kind: "ready"; mode: string };

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const idx = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024))
  );
  return `${(bytes / 1024 ** idx).toFixed(1)} ${units[idx]}`;
}

export default function HostingDashboard() {
  const [status, setStatus] = useState<StatusState>({ kind: "loading" });
  const [projects, setProjects] = useState<HostingProject[]>([]);
  const [deployments, setDeployments] = useState<DeploymentJob[]>([]);
  const [domains, setDomains] = useState<DomainRecord[]>([]);
  const [providers, setProviders] = useState<PublicProviderConnection[]>([]);
  const [usage, setUsage] = useState<HostingUsage | null>(null);
  const [quota, setQuota] = useState<HostingQuota | null>(null);
  const [selectedLogs, setSelectedLogs] = useState<{
    deploymentId: string;
    entries: DeploymentLogEntry[];
  } | null>(null);
  const [actionMsg, setActionMsg] = useState<string>("");

  const loadDashboard = useCallback(async () => {
    setStatus({ kind: "loading" });
    try {
      const statusRes = await fetch("/api/hosting/status", { cache: "no-store" });
      if (statusRes.status === 403) {
        const body = (await statusRes.json().catch(() => ({}))) as {
          error?: string;
        };
        setStatus({
          kind: "disabled",
          message:
            body.error ||
            "BYO AI Hosting Engine is currently disabled (HOSTING_ENGINE_ENABLED=false).",
        });
        return;
      }
      const statusData = (await statusRes.json()) as { mode?: string };

      const [projRes, depRes, domRes, provRes, usageRes] = await Promise.all([
        fetch("/api/hosting/projects", { cache: "no-store" }),
        fetch("/api/hosting/deployments", { cache: "no-store" }),
        fetch("/api/hosting/domains", { cache: "no-store" }),
        fetch("/api/hosting/providers", { cache: "no-store" }),
        fetch("/api/hosting/usage", { cache: "no-store" }),
      ]);

      if (projRes.status === 401) {
        setStatus({ kind: "unauthenticated" });
        return;
      }

      const projJson = (await projRes.json()) as { projects?: HostingProject[] };
      const depJson = (await depRes.json()) as { deployments?: DeploymentJob[] };
      const domJson = (await domRes.json()) as { domains?: DomainRecord[] };
      const provJson = (await provRes.json()) as {
        connections?: PublicProviderConnection[];
      };
      const usageJson = (await usageRes.json()) as {
        usage?: HostingUsage;
        quota?: HostingQuota;
      };

      setProjects(projJson.projects ?? []);
      setDeployments(depJson.deployments ?? []);
      setDomains(domJson.domains ?? []);
      setProviders(provJson.connections ?? []);
      setUsage(usageJson.usage ?? null);
      setQuota(usageJson.quota ?? null);
      setStatus({ kind: "ready", mode: statusData.mode || "local_mock" });
    } catch {
      setStatus({
        kind: "disabled",
        message: "Unable to reach BYO AI Hosting API.",
      });
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  async function handleInspectLogs(deploymentId: string) {
    setActionMsg("");
    const res = await fetch(`/api/hosting/deployments/${deploymentId}`, {
      cache: "no-store",
    });
    if (!res.ok) {
      setActionMsg("Failed to load deployment logs.");
      return;
    }
    const data = (await res.json()) as {
      logs?: { deploymentId: string; entries: DeploymentLogEntry[] };
    };
    if (data.logs) setSelectedLogs(data.logs);
  }

  async function handleRedeploy(projectId: string) {
    setActionMsg("");
    const res = await fetch("/api/hosting/deployments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId,
        idempotencyKey: `redeploy-${Date.now()}`,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setActionMsg(data.error || "Redeploy failed.");
      return;
    }
    setActionMsg("Redeploy started (awaiting approval before publish).");
    await loadDashboard();
  }

  async function handleApprove(deploymentId: string) {
    setActionMsg("");
    const res = await fetch(`/api/hosting/deployments/${deploymentId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "approve" }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setActionMsg(data.error || "Approval failed.");
      return;
    }
    setActionMsg("Deployment approved and published.");
    await loadDashboard();
  }

  async function handleRollback(projectId: string, targetDeploymentId: string) {
    setActionMsg("");
    const res = await fetch("/api/hosting/deployments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "rollback",
        projectId,
        targetDeploymentId,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setActionMsg(data.error || "Rollback failed.");
      return;
    }
    setActionMsg("Rolled back to selected deployment.");
    await loadDashboard();
  }

  return (
    <main className="min-h-screen bg-white text-slate-900">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Header */}
        <header className="mb-8 flex flex-col gap-4 border-b border-orange-100 pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-700">
              <span>BYO AI Hosting</span>
              <span className="text-orange-400">•</span>
              <span>
                {status.kind === "ready"
                  ? `Mode: ${status.mode} (Mock Foundation)`
                  : "Foundation"}
              </span>
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Universal Hosting &amp; Deployment Dashboard
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Build, preview, approve, and publish websites on BYO AI Free Tier or
              your connected Vercel / Cloudflare accounts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center justify-center rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-600"
          >
            Refresh Status
          </button>
        </header>

        {actionMsg ? (
          <div className="mb-6 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-900">
            {actionMsg}
          </div>
        ) : null}

        {status.kind === "loading" ? (
          <div className="rounded-2xl border border-orange-100 bg-orange-50/40 p-8 text-center text-sm text-slate-600">
            Loading BYO AI Hosting status...
          </div>
        ) : null}

        {status.kind === "disabled" ? (
          <section className="rounded-2xl border border-orange-200 bg-orange-50/60 p-6">
            <h2 className="text-lg font-semibold text-slate-900">
              Hosting Engine Disabled (Safe Default)
            </h2>
            <p className="mt-2 text-sm text-slate-700">{status.message}</p>
            <p className="mt-2 text-xs text-slate-500">
              No mock deployments, domain verifications, or external provider calls
              are active while <code className="font-mono">HOSTING_ENGINE_ENABLED=false</code>.
            </p>
          </section>
        ) : null}

        {status.kind === "unauthenticated" ? (
          <section className="rounded-2xl border border-orange-200 bg-orange-50/60 p-6">
            <h2 className="text-lg font-semibold text-slate-900">
              Sign In Required
            </h2>
            <p className="mt-2 text-sm text-slate-700">
              Sign in with your Google account to manage your BYO AI websites,
              deployments, custom domains, and hosting quotas.
            </p>
          </section>
        ) : null}

        {status.kind === "ready" ? (
          <div className="space-y-8">
            {/* Usage & Quota */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
                <p className="text-xs font-medium text-slate-500">My Websites</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {usage?.websitesCount ?? 0} / {quota?.maxWebsites ?? 3}
                </p>
                <p className="mt-1 text-xs text-orange-600">Free Tier Quota</p>
              </div>
              <div className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
                <p className="text-xs font-medium text-slate-500">Storage Usage</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {formatBytes(usage?.storageBytesUsed ?? 0)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Limit: {formatBytes(quota?.maxStorageBytes ?? 0)}
                </p>
              </div>
              <div className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
                <p className="text-xs font-medium text-slate-500">Bandwidth (Month)</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {formatBytes(usage?.monthlyBandwidthBytesUsed ?? 0)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Limit: {formatBytes(quota?.maxMonthlyBandwidthBytes ?? 0)}
                </p>
              </div>
              <div className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
                <p className="text-xs font-medium text-slate-500">Build Usage</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {(usage?.buildMinutesUsed ?? 0).toFixed(2)} min
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Limit: {quota?.maxBuildMinutesPerMonth ?? 30} min/mo •{" "}
                  {usage?.deploymentsToday ?? 0}/{quota?.maxDeploymentsPerDay ?? 15} today
                </p>
              </div>
            </section>

            {/* My Websites */}
            <section className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm">
              <h2 className="text-lg font-semibold text-slate-900">My Websites</h2>
              {projects.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">
                  No websites created yet.
                </p>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                  {projects.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl border border-slate-200 p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-semibold text-slate-900">{p.name}</h3>
                          <p className="text-xs text-slate-500">
                            {p.subdomain}.byoai.com • {p.projectType} • {p.providerId}
                          </p>
                        </div>
                        <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-medium text-orange-800">
                          {p.status}
                        </span>
                      </div>
                      {p.liveUrl ? (
                        <p className="mt-2 truncate text-xs font-medium text-orange-600">
                          Live URL: {p.liveUrl}
                        </p>
                      ) : null}
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void handleRedeploy(p.id)}
                          className="rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-600"
                        >
                          Redeploy
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Deployment History & Failed Details */}
            <section className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm">
              <h2 className="text-lg font-semibold text-slate-900">
                Deployment History &amp; Build Logs
              </h2>
              {deployments.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">
                  No deployments recorded yet.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {deployments.map((d) => (
                    <div
                      key={d.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-slate-500">
                            {d.id.slice(0, 8)}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800">
                            {d.status}
                          </span>
                          {d.isMock ? (
                            <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-medium text-orange-700">
                              mock
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                          Stage: {d.currentStage} • Provider: {d.providerId}
                        </p>
                        {d.error ? (
                          <p className="mt-1 text-xs font-medium text-red-600">
                            Failure: {d.error}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void handleInspectLogs(d.id)}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Build Logs
                        </button>
                        {d.status === "awaiting_approval" ? (
                          <button
                            type="button"
                            onClick={() => void handleApprove(d.id)}
                            className="rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-600"
                          >
                            Approve &amp; Publish
                          </button>
                        ) : null}
                        {d.status === "live" ? (
                          <button
                            type="button"
                            onClick={() => void handleRollback(d.projectId, d.id)}
                            className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-medium text-orange-700 hover:bg-orange-100"
                          >
                            Rollback to Here
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {selectedLogs ? (
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-950 p-4 text-xs text-slate-100">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-semibold text-orange-300">
                      Build Logs ({selectedLogs.deploymentId.slice(0, 8)})
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedLogs(null)}
                      className="text-slate-400 hover:text-white"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-56 space-y-1 overflow-y-auto font-mono">
                    {selectedLogs.entries.length === 0 ? (
                      <p className="text-slate-400">No log entries recorded.</p>
                    ) : (
                      selectedLogs.entries.map((e, idx) => (
                        <div key={idx}>
                          <span className="text-orange-400">[{e.stage}]</span>{" "}
                          <span>{e.message}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : null}
            </section>

            {/* Custom Domains & Connected Providers */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <section className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm">
                <h2 className="text-lg font-semibold text-slate-900">
                  Custom Domains &amp; SSL
                </h2>
                {domains.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">
                    No custom domains attached.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {domains.map((dom) => (
                      <div
                        key={dom.id}
                        className="rounded-xl border border-slate-200 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between font-semibold text-slate-900">
                          <span>{dom.domain}</span>
                          <span className="text-orange-600">SSL: {dom.sslStatus}</span>
                        </div>
                        <p className="mt-1 text-slate-500">
                          Verified: {dom.verification.verified ? "Yes" : "Pending DNS TXT"}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm">
                <h2 className="text-lg font-semibold text-slate-900">
                  Connected Hosting Providers
                </h2>
                {providers.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">
                    No external providers connected (using BYO AI Free Tier).
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {providers.map((conn) => (
                      <div
                        key={conn.id}
                        className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">
                            {conn.label} ({conn.providerId})
                          </p>
                          <p className="text-slate-500">Token: {conn.tokenHint}</p>
                        </div>
                        <span className="rounded-full bg-orange-50 px-2.5 py-0.5 font-medium text-orange-700">
                          {conn.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        ) : null}
      </div>
    </main>
  );
}
