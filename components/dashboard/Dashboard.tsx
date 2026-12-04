"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useEco } from "@/components/ecosystem/EcosystemShell";
import { ECO_MODULES } from "@/lib/ecosystem";

type Repo = {
  full_name: string;
  description: string | null;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  language: string | null;
  updated_at: string;
  html_url: string;
  default_branch: string;
};

type Commit = {
  sha: string;
  commit: { message: string; author: { date: string; name: string } };
  html_url: string;
};

type GhState =
  | { state: "loading" }
  | { state: "ready"; repo: Repo; commit: Commit | null }
  | { state: "error"; message: string };

type ToolUsage = Record<string, number>;

const TOOL_NAMES: Record<string, string> = {
  "json-format": "JSON Formatter",
  "json-validate": "JSON Validator",
  "xml-format": "XML Formatter",
  base64: "Base64",
  "url-codec": "URL Encoder",
  jwt: "JWT Decoder",
  hash: "Hash Generator",
  regex: "Regex Tester",
  uuid: "UUID Generator",
  timestamp: "Timestamp Converter",
  color: "Colour Converter",
  markdown: "Markdown Preview",
  "html-format": "HTML Formatter",
  "css-minify": "CSS Minifier",
  "js-minify": "JS Minifier",
  entities: "HTML Entities",
  "number-base": "Number Base",
  "text-case": "Text Case",
  "word-count": "Word Counter",
  diff: "Diff Checker",
};

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} d ago`;
}

export default function Dashboard() {
  const { settings, toast } = useEco();
  const [gh, setGh] = useState<GhState>({ state: "loading" });
  const [usage, setUsage] = useState<ToolUsage>({});
  const [favorites, setFavorites] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [storage, setStorage] = useState<{ used: number; quota: number } | null>(null);
  const [online, setOnline] = useState(true);
  const [sw, setSw] = useState<string>("checking");
  const [refreshKey, setRefreshKey] = useState(0);
  const [now, setNow] = useState<number | null>(null);
  const [viewport, setViewport] = useState("");

  const loadGithub = useCallback(async () => {
    setGh({ state: "loading" });
    try {
      const [repoRes, commitRes] = await Promise.all([
        fetch("https://api.github.com/repos/demon-yt900/dev-portfolio", {
          headers: { Accept: "application/vnd.github+json" },
        }),
        fetch("https://api.github.com/repos/demon-yt900/dev-portfolio/commits?per_page=1", {
          headers: { Accept: "application/vnd.github+json" },
        }),
      ]);
      if (!repoRes.ok) {
        throw new Error(
          repoRes.status === 403 || repoRes.status === 429
            ? "GitHub API rate limit reached for this network. Try again later."
            : `GitHub returned HTTP ${repoRes.status}.`
        );
      }
      const repo = (await repoRes.json()) as Repo;
      let commit: Commit | null = null;
      if (commitRes.ok) {
        const commits = (await commitRes.json()) as Commit[];
        commit = commits[0] || null;
      }
      setGh({ state: "ready", repo, commit });
    } catch (error) {
      setGh({
        state: "error",
        message: error instanceof Error ? error.message : "Could not reach GitHub.",
      });
    }
  }, []);

  useEffect(() => {
    void loadGithub();
  }, [loadGithub, refreshKey]);

  useEffect(() => {
    try {
      setUsage(JSON.parse(localStorage.getItem("dev-tool-usage") || "{}"));
      setFavorites(JSON.parse(localStorage.getItem("dev-favorites") || "[]"));
      setRecent(JSON.parse(localStorage.getItem("dev-recent-tools") || "[]"));
    } catch {
      /* ignore */
    }
    setOnline(navigator.onLine);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    if (navigator.storage?.estimate) {
      navigator.storage.estimate().then((estimate) => {
        setStorage({ used: estimate.usage || 0, quota: estimate.quota || 0 });
      });
    }
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistration().then((registration) => {
        setSw(registration ? (registration.active ? "active" : "installing") : "not registered");
      }).catch(() => setSw("unavailable"));
    } else {
      setSw("unsupported");
    }

    const onUsed = () => {
      try {
        setUsage(JSON.parse(localStorage.getItem("dev-tool-usage") || "{}"));
        setRecent(JSON.parse(localStorage.getItem("dev-recent-tools") || "[]"));
      } catch {
        /* ignore */
      }
    };
    window.addEventListener("dev:tool-used", onUsed);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("dev:tool-used", onUsed);
    };
  }, []);

  useEffect(() => {
    setNow(Date.now());
    const readViewport = () => setViewport(`${window.innerWidth} × ${window.innerHeight}`);
    readViewport();
    window.addEventListener("resize", readViewport);
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("resize", readViewport);
    };
  }, []);

  const topTools = useMemo(
    () =>
      Object.entries(usage)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([id, count]) => ({ id, name: TOOL_NAMES[id] || id, count })),
    [usage]
  );

  const totalRuns = useMemo(() => Object.values(usage).reduce((sum, value) => sum + value, 0), [usage]);

  return (
    <div className="dash">
      <div className="dash-head">
        <div className="dash-clock">
          <span className="eco-kicker">Command center</span>
          <b>
            {now
              ? new Date(now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
              : "—:—"}
          </b>
          <small>{now ? new Date(now).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" }) : "loading clock"}</small>
        </div>
        <div className="dash-head-actions">
          <span className={`dash-pill ${online ? "is-good" : "is-bad"}`}>{online ? "● online" : "● offline"}</span>
          <span className="dash-pill">theme: {settings.theme}</span>
          <button type="button" className="eco-btn" onClick={() => { setRefreshKey((value) => value + 1); toast("GitHub data refreshed"); }}>
            Refresh data
          </button>
        </div>
      </div>

      <div className="dash-kpis">
        <div className="dash-kpi">
          <span>Modules</span>
          <b>{ECO_MODULES.length}</b>
          <small>registered routes</small>
        </div>
        <div className="dash-kpi">
          <span>Tool runs</span>
          <b>{totalRuns}</b>
          <small>on this device</small>
        </div>
        <div className="dash-kpi">
          <span>GitHub stars</span>
          <b>{gh.state === "ready" ? gh.repo.stargazers_count : "—"}</b>
          <small>{gh.state === "ready" ? "live from GitHub" : gh.state === "loading" ? "loading…" : "unavailable"}</small>
        </div>
        <div className="dash-kpi">
          <span>Last commit</span>
          <b>{gh.state === "ready" && gh.commit ? timeAgo(gh.commit.commit.author.date) : "—"}</b>
          <small>{gh.state === "ready" ? gh.repo.default_branch : "unavailable"}</small>
        </div>
      </div>

      <div className="dash-grid">
        <section className="dash-card dash-github">
          <div className="dash-card-head">
            <div>
              <span className="eco-kicker">Verified GitHub</span>
              <h2>Repository pulse</h2>
            </div>
            <span className="dash-source">api.github.com</span>
          </div>

          {gh.state === "loading" && <p className="dash-muted">Fetching public repository data…</p>}
          {gh.state === "error" && (
            <div className="dash-error">
              <b>GitHub data is unavailable.</b>
              <p>{gh.message}</p>
              <button type="button" className="eco-btn" onClick={() => setRefreshKey((value) => value + 1)}>Retry</button>
            </div>
          )}
          {gh.state === "ready" && (
            <>
              <div className="dash-repo">
                <a href={gh.repo.html_url} target="_blank" rel="noreferrer noopener">
                  {gh.repo.full_name} ↗
                </a>
                <p>{gh.repo.description || "No repository description."}</p>
              </div>
              <div className="dash-repo-stats">
                <div><b>{gh.repo.stargazers_count}</b><span>stars</span></div>
                <div><b>{gh.repo.forks_count}</b><span>forks</span></div>
                <div><b>{gh.repo.open_issues_count}</b><span>open issues</span></div>
                <div><b>{gh.repo.language || "—"}</b><span>language</span></div>
              </div>
              {gh.commit && (
                <div className="dash-commit">
                  <span>Latest commit</span>
                  <code>{gh.commit.sha.slice(0, 7)}</code>
                  <p>{gh.commit.commit.message.split("\n")[0]}</p>
                  <small>{new Date(gh.commit.commit.author.date).toLocaleString()}</small>
                  <a href={gh.commit.html_url} target="_blank" rel="noreferrer noopener">View diff ↗</a>
                </div>
              )}
              <p className="dash-muted">
                Updated {timeAgo(gh.repo.updated_at)}. Public data, cached by GitHub
                for up to a few minutes.
              </p>
            </>
          )}
        </section>

        <section className="dash-card">
          <div className="dash-card-head">
            <div>
              <span className="eco-kicker">Local analytics</span>
              <h2>Your tool usage</h2>
            </div>
            <span className="dash-source">localStorage</span>
          </div>
          {topTools.length === 0 ? (
            <p className="dash-muted">
              No tools used yet on this device. Open the{" "}
              <Link href="/tools">Tools hub</Link> and run something.
            </p>
          ) : (
            <div className="dash-bars">
              {topTools.map((tool) => {
                const max = topTools[0]?.count || 1;
                return (
                  <div key={tool.id} className="dash-bar">
                    <span>{tool.name}</span>
                    <div><i style={{ width: `${Math.max(8, (tool.count / max) * 100)}%` }} /></div>
                    <b>{tool.count}</b>
                  </div>
                );
              })}
            </div>
          )}
          <div className="dash-mini">
            <div><span>Favourites</span><b>{favorites.length}</b></div>
            <div><span>Recent tools</span><b>{recent.length}</b></div>
          </div>
        </section>

        <section className="dash-card">
          <div className="dash-card-head">
            <div>
              <span className="eco-kicker">Modules</span>
              <h2>What is actually here</h2>
            </div>
          </div>
          <div className="dash-modules">
            {ECO_MODULES.map((module) => (
              <Link key={module.slug} href={module.href} className="dash-module">
                <b>{module.icon}</b>
                <span>
                  <strong>{module.title}</strong>
                  <small>{module.kicker}</small>
                </span>
                <em className={`dash-state dash-state-${module.status}`}>
                  {module.status === "config" ? "needs key" : module.status === "live" ? "live" : "local"}
                </em>
              </Link>
            ))}
          </div>
        </section>

        <section className="dash-card">
          <div className="dash-card-head">
            <div>
              <span className="eco-kicker">Environment</span>
              <h2>Honest system health</h2>
            </div>
          </div>
          <div className="dash-health">
            <div><span>Network</span><b className={online ? "ok" : "bad"}>{online ? "online" : "offline"}</b></div>
            <div><span>Service worker</span><b>{sw}</b></div>
            <div><span>Storage used</span><b>{storage ? `${(storage.used / 1024).toFixed(1)} KB` : "unavailable"}</b></div>
            <div><span>Storage quota</span><b>{storage && storage.quota ? `${(storage.quota / 1024 / 1024).toFixed(0)} MB` : "—"}</b></div>
            <div><span>Viewport</span><b>{viewport || "—"}</b></div>
            <div><span>Reduced motion</span><b>{settings.reducedMotion ? "on" : "off"}</b></div>
            <div><span>High contrast</span><b>{settings.highContrast ? "on" : "off"}</b></div>
            <div><span>AI provider</span><b>check the AI lab</b></div>
          </div>
          <p className="dash-muted">
            These values come from this browser. Nothing is estimated or
            simulated. GitHub is the only external data source on this page.
          </p>
        </section>
      </div>
    </div>
  );
}
