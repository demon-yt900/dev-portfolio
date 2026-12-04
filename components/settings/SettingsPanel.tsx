"use client";

import { useEffect, useState } from "react";
import { useEco, type EcoSettings } from "@/components/ecosystem/EcosystemShell";

const THEMES: { id: EcoSettings["theme"]; label: string; note: string }[] = [
  { id: "light", label: "Light", note: "Warm paper, ink type, orange accents." },
  { id: "dark", label: "Dark", note: "Deep charcoal with neon edge light." },
  { id: "hybrid", label: "Hybrid", note: "Light shell, dark work surfaces." },
];

const ACCENTS: { id: EcoSettings["accent"]; label: string; color: string }[] = [
  { id: "orange", label: "Orange", color: "#ff6b1a" },
  { id: "cyan", label: "Cyan", color: "#22b8cf" },
  { id: "violet", label: "Violet", color: "#7a4cff" },
];

const SHORTCUTS = [
  { keys: ["⌘", "K"], label: "Open command palette" },
  { keys: ["/"], label: "Focus search (tools & knowledge)" },
  { keys: ["G", "H"], label: "Go home" },
  { keys: ["G", "T"], label: "Go to tools" },
  { keys: ["G", "S"], label: "Go to studio" },
  { keys: ["G", "A"], label: "Go to AI lab" },
  { keys: ["?"], label: "Show shortcut help" },
  { keys: ["Esc"], label: "Close overlay" },
];

const LOCAL_KEYS = [
  "dev-eco-settings",
  "dev-favorites",
  "dev-recent-tools",
  "dev-tool-usage",
  "dev-ai-sessions",
  "dev-theme",
];

function bytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(2)} MB`;
}

export default function SettingsPanel() {
  const { settings, update, toast, installPrompt } = useEco();
  const [used, setUsed] = useState<number | null>(null);
  const [exported, setExported] = useState(false);
  const [sw, setSw] = useState("checking");

  const measure = () => {
    try {
      let total = 0;
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        total += key.length + (localStorage.getItem(key)?.length || 0);
      }
      setUsed(total * 2);
    } catch {
      setUsed(null);
    }
  };

  useEffect(() => {
    measure();
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistration()
        .then((registration) => setSw(registration?.active ? "active" : registration ? "installing" : "not registered"))
        .catch(() => setSw("unavailable"));
    } else {
      setSw("unsupported");
    }
  }, []);

  const exportData = () => {
    const data: Record<string, unknown> = { settings, exportedAt: new Date().toISOString() };
    try {
      LOCAL_KEYS.forEach((key) => {
        const value = localStorage.getItem(key);
        if (value) {
          try {
            data[key] = JSON.parse(value);
          } catch {
            data[key] = value;
          }
        }
      });
    } catch {
      /* ignore */
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "dev-ecosystem-settings.json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExported(true);
    toast("Settings exported");
  };

  const clearAll = () => {
    if (!window.confirm("Clear favourites, recents, tool usage, AI history and theme settings from this browser?")) return;
    try {
      LOCAL_KEYS.forEach((key) => localStorage.removeItem(key));
      measure();
      toast("Local data cleared — reload to reset the theme");
    } catch {
      toast("Could not clear local storage");
    }
  };

  return (
    <div className="set">
      <section className="set-card">
        <div className="set-card-head">
          <div>
            <span className="eco-kicker">Appearance</span>
            <h2>Theme</h2>
          </div>
          <span className="set-current">{settings.theme}</span>
        </div>
        <div className="set-options">
          {THEMES.map((theme) => (
            <button
              key={theme.id}
              type="button"
              className={`set-option${settings.theme === theme.id ? " is-active" : ""}`}
              onClick={() => update({ theme: theme.id })}
              aria-pressed={settings.theme === theme.id}
            >
              <b>{theme.label}</b>
              <small>{theme.note}</small>
            </button>
          ))}
        </div>
      </section>

      <section className="set-card">
        <div className="set-card-head">
          <div>
            <span className="eco-kicker">Accent</span>
            <h2>Signature colour</h2>
          </div>
        </div>
        <div className="set-accents">
          {ACCENTS.map((accent) => (
            <button
              key={accent.id}
              type="button"
              className={`set-accent${settings.accent === accent.id ? " is-active" : ""}`}
              onClick={() => update({ accent: accent.id })}
              aria-pressed={settings.accent === accent.id}
            >
              <i style={{ background: accent.color }} />
              {accent.label}
            </button>
          ))}
        </div>
        <p className="set-note">
          The accent drives buttons, links, focus rings and chart bars across
          every ecosystem module.
        </p>
      </section>

      <section className="set-card">
        <div className="set-card-head">
          <div>
            <span className="eco-kicker">Language</span>
            <h2>Interface labels</h2>
          </div>
        </div>
        <div className="set-row">
          <button
            type="button"
            className={`set-option set-option-inline${settings.lang === "en" ? " is-active" : ""}`}
            onClick={() => update({ lang: "en" })}
          >
            <b>English</b>
          </button>
          <button
            type="button"
            className={`set-option set-option-inline${settings.lang === "hi" ? " is-active" : ""}`}
            onClick={() => update({ lang: "hi" })}
          >
            <b>हिन्दी</b>
          </button>
        </div>
        <p className="set-note">
          Hindi currently localises the navigation labels. Long-form content
          stays in English until a full translation is written.
        </p>
      </section>

      <section className="set-card">
        <div className="set-card-head">
          <div>
            <span className="eco-kicker">Accessibility</span>
            <h2>Comfort controls</h2>
          </div>
        </div>
        <div className="set-toggles">
          <label className="set-toggle">
            <span>
              <b>Reduced motion</b>
              <small>Disable reveals, parallax and canvas animation.</small>
            </span>
            <input
              type="checkbox"
              checked={settings.reducedMotion}
              onChange={(event) => update({ reducedMotion: event.target.checked })}
            />
          </label>
          <label className="set-toggle">
            <span>
              <b>High contrast</b>
              <small>Stronger borders and text contrast.</small>
            </span>
            <input
              type="checkbox"
              checked={settings.highContrast}
              onChange={(event) => update({ highContrast: event.target.checked })}
            />
          </label>
          <label className="set-toggle">
            <span>
              <b>Interface sound</b>
              <small>Reserved for explicit sound actions such as the universe tone.</small>
            </span>
            <input
              type="checkbox"
              checked={settings.sound}
              onChange={(event) => update({ sound: event.target.checked })}
            />
          </label>
        </div>
      </section>

      <section className="set-card">
        <div className="set-card-head">
          <div>
            <span className="eco-kicker">App</span>
            <h2>Install & offline</h2>
          </div>
          <span className={`set-current${sw === "active" ? " is-good" : ""}`}>{sw}</span>
        </div>
        <div className="set-row">
          <button
            type="button"
            className="eco-btn eco-btn-primary"
            onClick={() => {
              if (installPrompt) void installPrompt();
              else toast("Use your browser menu → Install app");
            }}
          >
            {installPrompt ? "Install this app" : "How to install"}
          </button>
          <button
            type="button"
            className="eco-btn"
            onClick={() => {
              measure();
              toast("Storage measured");
            }}
          >
            Measure storage
          </button>
        </div>
        <p className="set-note">
          Install support depends on the browser. On iOS, use Share → Add to Home
          Screen. The service worker caches visited pages for offline reading;
          it never caches API responses.
        </p>
      </section>

      <section className="set-card">
        <div className="set-card-head">
          <div>
            <span className="eco-kicker">Your data</span>
            <h2>Local storage</h2>
          </div>
          <span className="set-current">{used === null ? "unavailable" : bytes(used)}</span>
        </div>
        <p className="set-note">
          Favourites, recents, tool usage, AI chat history and these settings are
          stored in this browser. There are no accounts and no server-side
          profile.
        </p>
        <div className="set-row">
          <button type="button" className="eco-btn" onClick={exportData}>
            {exported ? "Exported ✓" : "Export as JSON"}
          </button>
          <button type="button" className="eco-btn set-danger" onClick={clearAll}>
            Clear local data
          </button>
        </div>
      </section>

      <section className="set-card set-wide">
        <div className="set-card-head">
          <div>
            <span className="eco-kicker">Keyboard</span>
            <h2>Shortcuts</h2>
          </div>
        </div>
        <div className="set-shortcuts">
          {SHORTCUTS.map((shortcut) => (
            <div key={shortcut.label}>
              <span>
                {shortcut.keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}
              </span>
              <b>{shortcut.label}</b>
            </div>
          ))}
        </div>
      </section>

      <section className="set-card set-wide">
        <div className="set-card-head">
          <div>
            <span className="eco-kicker">About</span>
            <h2>DEV — Ultimate Technology Ecosystem</h2>
          </div>
          <span className="set-current">v1.0</span>
        </div>
        <p className="set-note">
          A portfolio and local-first workshop: twenty developer tools, a binary
          art studio, a sandboxed playground, a Gemini portfolio assistant, a canvas
          universe, creative utilities, a guarded API client, a simulated
          terminal, engineering notes and this command center. No tracking
          scripts, no invented statistics.
        </p>
      </section>
    </div>
  );
}
