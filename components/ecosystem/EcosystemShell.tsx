"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ECO_MODULES,
  ECO_PRIMARY_LINKS,
  ECO_SECONDARY_LINKS,
} from "@/lib/ecosystem";

type Theme = "light" | "dark" | "hybrid";
type Accent = "orange" | "cyan" | "violet";
type Lang = "en" | "hi";

export type EcoSettings = {
  theme: Theme;
  accent: Accent;
  lang: Lang;
  reducedMotion: boolean;
  highContrast: boolean;
  sound: boolean;
};

const DEFAULTS: EcoSettings = {
  theme: "light",
  accent: "orange",
  lang: "en",
  reducedMotion: false,
  highContrast: false,
  sound: false,
};

const STORAGE_KEY = "dev-eco-settings";

type EcoContextValue = {
  settings: EcoSettings;
  update: (patch: Partial<EcoSettings>) => void;
  openSettings: () => void;
  toast: (message: string) => void;
  installPrompt: (() => Promise<void>) | null;
};

const EcoContext = createContext<EcoContextValue | null>(null);

export function useEco() {
  const value = useContext(EcoContext);
  if (!value) throw new Error("useEco must be used inside EcosystemShell");
  return value;
}

const HI_LABELS: Record<string, string> = {
  Tools: "टूल्स",
  Studio: "स्टूडियो",
  Playground: "प्लेग्राउंड",
  "AI Lab": "AI लैब",
  Universe: "यूनिवर्स",
  "Creative Studio": "क्रिएटिव स्टूडियो",
  "API Lab": "API लैब",
  Terminal: "टर्मिनल",
  Knowledge: "नॉलेज",
  "Command Center": "कमांड सेंटर",
  "QR Photo Studio": "QR फोटो स्टूडियो",
  Settings: "सेटिंग्स",
};

function readSettings(): EcoSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<EcoSettings>;
    return { ...DEFAULTS, ...parsed };
  } catch {
    return DEFAULTS;
  }
}

function applySettings(settings: EcoSettings) {
  const root = document.documentElement;
  root.dataset.ecoTheme = settings.theme;
  root.dataset.ecoAccent = settings.accent;
  root.dataset.ecoMotion = settings.reducedMotion ? "reduced" : "full";
  root.dataset.ecoContrast = settings.highContrast ? "high" : "normal";
  root.lang = settings.lang === "hi" ? "hi" : "en";
}

export default function EcosystemShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  const [settings, setSettings] = useState<EcoSettings>(DEFAULTS);
  const [hydrated, setHydrated] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [toastText, setToastText] = useState("");
  const [installEvent, setInstallEvent] = useState<{
    prompt: () => Promise<void>;
  } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const paletteInput = useRef<HTMLInputElement>(null);
  const gRef = useRef(false);
  const gTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const t = useCallback(
    (label: string) => (settings.lang === "hi" ? HI_LABELS[label] || label : label),
    [settings.lang]
  );

  const toast = useCallback((message: string) => {
    setToastText(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastText(""), 2400);
  }, []);

  const update = useCallback(
    (patch: Partial<EcoSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        applySettings(next);
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          /* storage can be unavailable */
        }
        return next;
      });
    },
    []
  );

  /* ---------- hydrate settings ---------- */
  useEffect(() => {
    const saved = readSettings();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      saved.reducedMotion = true;
    }
    setSettings(saved);
    applySettings(saved);
    setHydrated(true);
  }, []);

  /* ---------- PWA install + service worker ---------- */
  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      const e = event as Event & { prompt: () => Promise<void> };
      setInstallEvent({ prompt: () => e.prompt() });
    };
    const onInstalled = () => {
      setInstallEvent(null);
      toast("App installed ✓");
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);

    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        /* offline support is optional */
      });
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [toast]);

  /* ---------- lock body while overlays open ---------- */
  useEffect(() => {
    const open = mobileOpen || settingsOpen || paletteOpen || helpOpen;
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileOpen, settingsOpen, paletteOpen, helpOpen]);

  /* ---------- close on route change ---------- */
  useEffect(() => {
    setMobileOpen(false);
    setMoreOpen(false);
    setPaletteOpen(false);
    setHelpOpen(false);
  }, [pathname]);

  const commands = useMemo(() => {
    const moduleCommands = ECO_MODULES.map((m) => ({
      id: m.slug,
      label: m.title,
      hint: m.href,
      run: () => router.push(m.href),
    }));
    return [
      ...moduleCommands,
      { id: "home", label: "Portfolio home", hint: "/", run: () => router.push("/") },
      {
        id: "theme-light",
        label: "Theme: light",
        hint: "appearance",
        run: () => update({ theme: "light" }),
      },
      {
        id: "theme-dark",
        label: "Theme: dark",
        hint: "appearance",
        run: () => update({ theme: "dark" }),
      },
      {
        id: "theme-hybrid",
        label: "Theme: hybrid",
        hint: "appearance",
        run: () => update({ theme: "hybrid" }),
      },
      {
        id: "motion",
        label: settings.reducedMotion ? "Motion: enable" : "Motion: reduce",
        hint: "accessibility",
        run: () => update({ reducedMotion: !settings.reducedMotion }),
      },
      {
        id: "contrast",
        label: settings.highContrast ? "Contrast: normal" : "Contrast: high",
        hint: "accessibility",
        run: () => update({ highContrast: !settings.highContrast }),
      },
      {
        id: "settings",
        label: "Open settings",
        hint: "personalisation",
        run: () => setSettingsOpen(true),
      },
      {
        id: "help",
        label: "Keyboard shortcuts",
        hint: "?",
        run: () => setHelpOpen(true),
      },
    ];
  }, [router, settings.highContrast, settings.reducedMotion, update]);

  const filtered = commands.filter((command) =>
    `${command.label} ${command.hint}`.toLowerCase().includes(query.trim().toLowerCase())
  );

  const runCommand = (command?: (typeof commands)[number]) => {
    if (!command) return;
    command.run();
    setPaletteOpen(false);
    setQuery("");
  };

  /* ---------- keyboard shortcuts ---------- */
  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(
        el &&
          (el.tagName === "INPUT" ||
            el.tagName === "TEXTAREA" ||
            el.tagName === "SELECT" ||
            el.isContentEditable)
      );
    };

    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (event.key === "Escape") {
        setPaletteOpen(false);
        setHelpOpen(false);
        setSettingsOpen(false);
        setMoreOpen(false);
        setMobileOpen(false);
        return;
      }
      if (isTyping(event.target)) return;

      if (event.key === "?") {
        event.preventDefault();
        setHelpOpen((open) => !open);
        return;
      }

      if (event.key.toLowerCase() === "g") {
        gRef.current = true;
        if (gTimer.current) clearTimeout(gTimer.current);
        gTimer.current = setTimeout(() => {
          gRef.current = false;
        }, 1400);
        return;
      }

      if (gRef.current) {
        const routes: Record<string, string> = {
          t: "/tools",
          s: "/studio",
          p: "/playground",
          a: "/ai",
          u: "/universe",
          c: "/creative",
          l: "/api-lab",
          k: "/knowledge",
          d: "/dashboard",
          h: "/",
        };
        const target = routes[event.key.toLowerCase()];
        if (target) {
          event.preventDefault();
          gRef.current = false;
          router.push(target);
        }
      }
    };

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (gTimer.current) clearTimeout(gTimer.current);
    };
  }, [router]);

  useEffect(() => {
    if (paletteOpen) {
      setQuery("");
      setActive(0);
      const timer = setTimeout(() => paletteInput.current?.focus(), 30);
      return () => clearTimeout(timer);
    }
  }, [paletteOpen]);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

  const install = async () => {
    if (!installEvent) {
      toast("Use your browser menu → Install app");
      return;
    }
    await installEvent.prompt();
    setInstallEvent(null);
  };

  const clearLocalData = () => {
    const keys = [
      STORAGE_KEY,
      "dev-favorites",
      "dev-recent-tools",
      "dev-tool-usage",
      "dev-ai-history",
      "dev-terminal-history",
      "dev-visits",
    ];
    try {
      keys.forEach((key) => localStorage.removeItem(key));
      toast("Local ecosystem data cleared");
      update(DEFAULTS);
    } catch {
      toast("Could not clear local storage");
    }
  };

  const contextValue: EcoContextValue = {
    settings,
    update,
    openSettings: () => setSettingsOpen(true),
    toast,
    installPrompt: installEvent ? install : null,
  };

  return (
    <EcoContext.Provider value={contextValue}>
      <div className="eco-shell">
        <div className="eco-grid-bg" aria-hidden="true" />
        <div className="eco-glow eco-glow-a" aria-hidden="true" />
        <div className="eco-glow eco-glow-b" aria-hidden="true" />

        <header className="eco-nav-wrap">
          <nav className="eco-nav" aria-label="Ecosystem navigation">
            <Link href="/ecosystem" className="eco-logo" aria-label="Dev ecosystem home">
              dev<span>.</span>
              <em>ecosystem</em>
            </Link>

            <div className="eco-nav-links">
              {ECO_PRIMARY_LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className={isActive(link.href) ? "is-active" : ""}
                >
                  {t(link.label)}
                </Link>
              ))}

              <div className="eco-more">
                <button
                  type="button"
                  className={ECO_SECONDARY_LINKS.some((l) => isActive(l.href)) ? "is-active" : ""}
                  aria-expanded={moreOpen}
                  onClick={() => setMoreOpen((open) => !open)}
                >
                  More <span aria-hidden="true">▾</span>
                </button>
                {moreOpen && (
                  <div className="eco-more-menu">
                    {ECO_SECONDARY_LINKS.map((link) => (
                      <Link
                        key={link.href}
                        href={link.href}
                        className={isActive(link.href) ? "is-active" : ""}
                      >
                        <span>{t(link.label)}</span>
                        <em>{link.href}</em>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="eco-nav-actions">
              <button
                type="button"
                className="eco-kbd-btn"
                onClick={() => setPaletteOpen(true)}
                aria-label="Open command palette"
              >
                <kbd>⌘</kbd>
                <kbd>K</kbd>
              </button>
              <button
                type="button"
                className="eco-icon-btn"
                onClick={() => setSettingsOpen(true)}
                aria-label="Open settings"
              >
                ⚙
              </button>
              <button
                type="button"
                className={`eco-menu-btn${mobileOpen ? " is-open" : ""}`}
                onClick={() => setMobileOpen((open) => !open)}
                aria-label={mobileOpen ? "Close menu" : "Open menu"}
                aria-expanded={mobileOpen}
              >
                <span />
                <span />
              </button>
            </div>
          </nav>
        </header>

        <div className={`eco-mobile${mobileOpen ? " is-open" : ""}`}>
          <div className="eco-mobile-inner">
            <span className="eco-mobile-label">Modules</span>
            {ECO_MODULES.map((module) => (
              <Link
                key={module.slug}
                href={module.href}
                className={isActive(module.href) ? "is-active" : ""}
              >
                <b>{module.icon}</b>
                <span>{t(module.title)}</span>
                <em>{module.kicker}</em>
              </Link>
            ))}
            <Link href="/" className="eco-mobile-home">
              ← Portfolio home
            </Link>
          </div>
        </div>

        <main className="eco-main">{children}</main>

        <footer className="eco-footer">
          <div className="eco-footer-main">
            <div>
              <Link href="/ecosystem" className="eco-logo">
                dev<span>.</span>
                <em>ecosystem</em>
              </Link>
              <p>
                Always dream beyond your means. Built with Next.js, TypeScript,
                Canvas and a healthy distrust of unnecessary dependencies.
              </p>
            </div>
            <div className="eco-footer-cols">
              <div>
                <strong>Build</strong>
                <Link href="/tools">Developer Tools</Link>
                <Link href="/studio">Binary Studio</Link>
                <Link href="/playground">Playground</Link>
                <Link href="/creative">Creative Studio</Link>
              </div>
              <div>
                <strong>Explore</strong>
                <Link href="/ai">AI Lab</Link>
                <Link href="/universe">Universe</Link>
                <Link href="/knowledge">Knowledge</Link>
                <Link href="/dashboard">Command Center</Link>
              </div>
              <div>
                <strong>Dev</strong>
                <a href="https://github.com/demon-yt900" target="_blank" rel="noreferrer">
                  GitHub ↗
                </a>
                <a href="https://instagram.com/_dev.91_" target="_blank" rel="noreferrer">
                  Instagram ↗
                </a>
                <a href="mailto:devdeveloper349@gmail.com">Email ↗</a>
                <Link href="/">Portfolio</Link>
              </div>
              <div>
                <strong>BYO AI &amp; Legal</strong>
                <Link href="/pricing">Pricing</Link>
                <Link href="/terms">Terms &amp; Conditions</Link>
                <Link href="/privacy">Privacy Policy</Link>
                <Link href="/refund">Refund &amp; Cancellation</Link>
                <Link href="/contact">Contact</Link>
              </div>
            </div>
          </div>
          <div className="eco-footer-bottom">
            <span>© 2026 Dev · Ecosystem v1</span>
            <span className="eco-footer-hints">
              <button type="button" onClick={() => setHelpOpen(true)}>
                Shortcuts <kbd>?</kbd>
              </button>
              <button type="button" onClick={() => setPaletteOpen(true)}>
                Command <kbd>⌘K</kbd>
              </button>
              <button type="button" onClick={install}>
                Install app
              </button>
            </span>
          </div>
        </footer>

        {/* settings drawer */}
        <div
          className={`eco-overlay${settingsOpen ? " is-open" : ""}`}
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSettingsOpen(false);
          }}
        >
          <aside className="eco-drawer" role="dialog" aria-modal="true" aria-label="Settings">
            <div className="eco-drawer-head">
              <div>
                <span>Personalisation</span>
                <h2>Make it yours</h2>
              </div>
              <button type="button" onClick={() => setSettingsOpen(false)} aria-label="Close settings">
                ×
              </button>
            </div>

            <div className="eco-setting-group">
              <label>Theme</label>
              <div className="eco-segment">
                {(["light", "dark", "hybrid"] as Theme[]).map((theme) => (
                  <button
                    key={theme}
                    type="button"
                    className={settings.theme === theme ? "is-active" : ""}
                    onClick={() => update({ theme })}
                  >
                    {theme}
                  </button>
                ))}
              </div>
            </div>

            <div className="eco-setting-group">
              <label>Accent</label>
              <div className="eco-swatches">
                {(["orange", "cyan", "violet"] as Accent[]).map((accent) => (
                  <button
                    key={accent}
                    type="button"
                    className={`eco-swatch eco-swatch-${accent}${
                      settings.accent === accent ? " is-active" : ""
                    }`}
                    onClick={() => update({ accent })}
                    aria-label={`${accent} accent`}
                    aria-pressed={settings.accent === accent}
                  />
                ))}
              </div>
            </div>

            <div className="eco-setting-group">
              <label htmlFor="eco-lang">Language</label>
              <select
                id="eco-lang"
                value={settings.lang}
                onChange={(event) => update({ lang: event.target.value as Lang })}
              >
                <option value="en">English</option>
                <option value="hi">हिंदी (interface labels)</option>
              </select>
              <small>Article and tool content stays in English.</small>
            </div>

            <div className="eco-toggle-list">
              <label>
                <span>
                  <b>Reduce motion</b>
                  <small>Turn off ambient animation and transitions.</small>
                </span>
                <input
                  type="checkbox"
                  checked={settings.reducedMotion}
                  onChange={(event) => update({ reducedMotion: event.target.checked })}
                />
              </label>
              <label>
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
              <label>
                <span>
                  <b>Universe sound</b>
                  <small>Ambient audio is opt-in on the Universe page.</small>
                </span>
                <input
                  type="checkbox"
                  checked={settings.sound}
                  onChange={(event) => update({ sound: event.target.checked })}
                />
              </label>
            </div>

            <div className="eco-drawer-actions">
              <button type="button" className="eco-btn eco-btn-primary" onClick={install}>
                Install app
              </button>
              <button type="button" className="eco-btn" onClick={clearLocalData}>
                Clear local data
              </button>
              <Link href="/settings" className="eco-btn" onClick={() => setSettingsOpen(false)}>
                Full settings
              </Link>
            </div>
          </aside>
        </div>

        {/* command palette */}
        {paletteOpen && (
          <div
            className="eco-overlay is-open eco-palette-overlay"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setPaletteOpen(false);
            }}
          >
            <div className="eco-palette" role="dialog" aria-modal="true" aria-label="Command palette">
              <div className="eco-palette-head">
                <span>›</span>
                <input
                  ref={paletteInput}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setActive(0);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      setActive((index) => (index + 1) % Math.max(filtered.length, 1));
                    } else if (event.key === "ArrowUp") {
                      event.preventDefault();
                      setActive(
                        (index) =>
                          (index - 1 + Math.max(filtered.length, 1)) %
                          Math.max(filtered.length, 1)
                      );
                    } else if (event.key === "Enter") {
                      event.preventDefault();
                      runCommand(filtered[active]);
                    }
                  }}
                  placeholder="Jump to a module or run an action…"
                  aria-label="Search commands"
                />
                <kbd>esc</kbd>
              </div>
              <ul>
                {filtered.length === 0 && <li className="eco-palette-empty">No match for “{query}”</li>}
                {filtered.map((command, index) => (
                  <li key={command.id}>
                    <button
                      type="button"
                      className={index === active ? "is-active" : ""}
                      onMouseEnter={() => setActive(index)}
                      onClick={() => runCommand(command)}
                    >
                      <span>{command.label}</span>
                      <em>{command.hint}</em>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="eco-palette-foot">
                <span>↑↓ navigate</span>
                <span>↵ run</span>
                <span>⌘K toggle</span>
              </div>
            </div>
          </div>
        )}

        {/* shortcut help */}
        {helpOpen && (
          <div
            className="eco-overlay is-open"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setHelpOpen(false);
            }}
          >
            <div className="eco-help" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
              <div className="eco-drawer-head">
                <div>
                  <span>Keyboard</span>
                  <h2>Move faster</h2>
                </div>
                <button type="button" onClick={() => setHelpOpen(false)} aria-label="Close shortcuts">
                  ×
                </button>
              </div>
              <div className="eco-shortcut-grid">
                <div><kbd>⌘</kbd><kbd>K</kbd><span>Command palette</span></div>
                <div><kbd>?</kbd><span>Shortcut help</span></div>
                <div><kbd>g</kbd><kbd>t</kbd><span>Tools</span></div>
                <div><kbd>g</kbd><kbd>s</kbd><span>Binary Studio</span></div>
                <div><kbd>g</kbd><kbd>p</kbd><span>Playground</span></div>
                <div><kbd>g</kbd><kbd>a</kbd><span>AI Lab</span></div>
                <div><kbd>g</kbd><kbd>u</kbd><span>Universe</span></div>
                <div><kbd>g</kbd><kbd>d</kbd><span>Dashboard</span></div>
                <div><kbd>g</kbd><kbd>h</kbd><span>Portfolio home</span></div>
                <div><kbd>esc</kbd><span>Close overlays</span></div>
              </div>
            </div>
          </div>
        )}

        {toastText && <div className="eco-toast">{toastText}</div>}
        {!hydrated && <span className="sr-only">Loading ecosystem settings</span>}
      </div>
    </EcoContext.Provider>
  );
}
