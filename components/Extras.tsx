"use client";

import { useEffect, useRef, useState } from "react";

type Vibe = "cream" | "night" | "neon";

const VIBES: { id: Vibe; label: string; swatch: string }[] = [
  { id: "cream", label: "Cream", swatch: "#fff7ea" },
  { id: "night", label: "Night", swatch: "#141019" },
  { id: "neon", label: "Neon", swatch: "#05110d" },
];

type Cmd = {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
};

const KONAMI = [
  "ArrowUp",
  "ArrowUp",
  "ArrowDown",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowLeft",
  "ArrowRight",
  "b",
  "a",
];

function goTo(hash: string) {
  const el = document.querySelector(hash);
  if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
}

export default function Extras({
  email,
  instagram,
}: {
  email: string;
  instagram: string;
}) {
  /* ---------------- vibe / theme ---------------- */
  const [vibe, setVibe] = useState<Vibe>("cream");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("dev-vibe") as Vibe | null;
      if (saved && VIBES.some((v) => v.id === saved)) {
        setVibe(saved);
        document.documentElement.dataset.vibe = saved;
      }
    } catch {
      /* ignore */
    }
  }, []);

  const applyVibe = (next: Vibe) => {
    setVibe(next);
    document.documentElement.dataset.vibe = next;
    try {
      localStorage.setItem("dev-vibe", next);
    } catch {
      /* ignore */
    }
  };

  /* ---------------- command palette ---------------- */
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdkOpen((o) => !o);
      }
      if (e.key === "Escape") setCmdkOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!cmdkOpen) return;
    setQuery("");
    setActive(0);
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    document.body.style.overflow = "hidden";
    return () => {
      clearTimeout(t);
      document.body.style.overflow = "";
    };
  }, [cmdkOpen]);

  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(email);
      flashToast("Email copied ✓");
    } catch {
      flashToast("Copy failed — long press the address");
    }
  };

  const commands: Cmd[] = [
    { id: "about", label: "Go to About", hint: "#about", run: () => goTo("#about") },
    { id: "work", label: "Go to Work", hint: "#work", run: () => goTo("#work") },
    { id: "skills", label: "Go to Skills", hint: "#skills", run: () => goTo("#skills") },
    { id: "contact", label: "Go to Contact", hint: "#contact", run: () => goTo("#contact") },
    { id: "top", label: "Back to top", hint: "↑", run: () => goTo("#top") },
    { id: "copy", label: "Copy email address", hint: email, run: copyEmail },
    { id: "mail", label: "Email Dev", hint: "mailto", run: () => (window.location.href = `mailto:${email}`) },
    { id: "ig", label: "Open Instagram", hint: "@_dev.91_", run: () => window.open(instagram, "_blank", "noopener") },
    { id: "v-cream", label: "Vibe: Cream", hint: "theme", run: () => applyVibe("cream") },
    { id: "v-night", label: "Vibe: Night", hint: "theme", run: () => applyVibe("night") },
    { id: "v-neon", label: "Vibe: Neon", hint: "theme", run: () => applyVibe("neon") },
  ];

  const filtered = commands.filter((c) =>
    `${c.label} ${c.hint ?? ""}`.toLowerCase().includes(query.trim().toLowerCase())
  );

  const runCommand = (cmd?: Cmd) => {
    if (!cmd) return;
    cmd.run();
    setCmdkOpen(false);
  };

  const onCmdkKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % Math.max(filtered.length, 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + Math.max(filtered.length, 1)) % Math.max(filtered.length, 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      runCommand(filtered[active]);
    }
  };

  /* ---------------- toast ---------------- */
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function flashToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2200);
  }

  /* ---------------- konami + confetti ---------------- */
  const [party, setParty] = useState(false);
  const [pieces, setPieces] = useState<
    { left: number; delay: number; dur: number; color: string; rot: number }[]
  >([]);
  const seq = useRef<string[]>([]);

  useEffect(() => {
    const palette = ["#7c4dff", "#ff5ca8", "#c8f53c", "#5fd4ff", "#ff8a3d"];
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      seq.current = [...seq.current, key].slice(-KONAMI.length);
      if (seq.current.join("|") === KONAMI.join("|")) {
        setPieces(
          Array.from({ length: 90 }, () => ({
            left: Math.random() * 100,
            delay: Math.random() * 0.5,
            dur: 2 + Math.random() * 1.8,
            color: palette[Math.floor(Math.random() * palette.length)],
            rot: Math.random() * 360,
          }))
        );
        setParty(true);
        flashToast("🎉 Party mode unlocked — you found the Konami code!");
        setTimeout(() => setParty(false), 3000);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* ---------------- custom cursor ---------------- */
  const dotRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    const dot = dotRef.current;
    const ring = ringRef.current;
    if (!dot || !ring) return;

    let mx = -100;
    let my = -100;
    let rx = -100;
    let ry = -100;
    let raf = 0;
    let visible = false;

    const show = () => {
      if (!visible) {
        visible = true;
        dot.style.opacity = "1";
        ring.style.opacity = "1";
      }
    };

    const onMove = (e: MouseEvent) => {
      mx = e.clientX;
      my = e.clientY;
      show();
    };

    const tick = () => {
      rx += (mx - rx) * 0.16;
      ry += (my - ry) * 0.16;
      dot.style.transform = `translate3d(${mx}px, ${my}px, 0) translate(-50%, -50%)`;
      ring.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%) scale(${
        document.body.dataset.cursorHot === "1" ? 1.6 : 1
      })`;
      raf = requestAnimationFrame(tick);
    };

    const onOver = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      document.body.dataset.cursorHot = t.closest("a, button, [role='button'], input, textarea") ? "1" : "0";
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseover", onOver);
    raf = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseover", onOver);
      cancelAnimationFrame(raf);
    };
  }, []);

  /* ---------------- scroll progress ---------------- */
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const onScroll = () => {
      const h = document.documentElement.scrollHeight - window.innerHeight;
      setProgress(h > 0 ? Math.min(100, (window.scrollY / h) * 100) : 0);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <>
      {/* scroll progress */}
      <div className="ux-progress" aria-hidden="true">
        <span style={{ width: `${progress}%` }} />
      </div>

      {/* custom cursor */}
      <div ref={dotRef} className="ux-cursor-dot" aria-hidden="true" />
      <div ref={ringRef} className="ux-cursor-ring" aria-hidden="true" />

      {/* floating controls */}
      <div className="ux-dock">
        <button
          type="button"
          className="ux-cmd-btn"
          onClick={() => setCmdkOpen(true)}
          aria-label="Open command palette"
        >
          <kbd>⌘</kbd>
          <kbd>K</kbd>
          <span>menu</span>
        </button>

        <div className="ux-vibes" role="group" aria-label="Change color vibe">
          {VIBES.map((v) => (
            <button
              key={v.id}
              type="button"
              className="ux-vibe"
              style={{ background: v.swatch }}
              aria-label={`${v.label} vibe`}
              aria-pressed={vibe === v.id}
              title={`${v.label} vibe`}
              onClick={() => applyVibe(v.id)}
            />
          ))}
        </div>
      </div>

      {/* command palette */}
      {cmdkOpen && (
        <div
          className="ux-cmdk-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setCmdkOpen(false);
          }}
        >
          <div className="ux-cmdk" role="dialog" aria-modal="true" aria-label="Command palette">
            <div className="ux-cmdk-head">
              <span className="ux-cmdk-prompt">›</span>
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onCmdkKey}
                placeholder="Type a command…"
                aria-label="Search commands"
              />
              <kbd>esc</kbd>
            </div>
            <ul className="ux-cmdk-list">
              {filtered.length === 0 && (
                <li className="ux-cmdk-empty">No commands match “{query}”</li>
              )}
              {filtered.map((c, i) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className={`ux-cmdk-item${i === active ? " is-active" : ""}`}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => runCommand(c)}
                  >
                    <span>{c.label}</span>
                    {c.hint && <em>{c.hint}</em>}
                  </button>
                </li>
              ))}
            </ul>
            <div className="ux-cmdk-foot">
              <span>↑↓ navigate</span>
              <span>↵ run</span>
              <span>esc close</span>
            </div>
          </div>
        </div>
      )}

      {/* toast */}
      {toast && <div className="ux-toast">{toast}</div>}

      {/* confetti */}
      {party && (
        <div className="ux-confetti-layer" aria-hidden="true">
          {pieces.map((p, i) => (
            <span
              key={i}
              className="ux-confetti"
              style={{
                left: `${p.left}%`,
                background: p.color,
                animationDelay: `${p.delay}s`,
                animationDuration: `${p.dur}s`,
                transform: `rotate(${p.rot}deg)`,
              }}
            />
          ))}
        </div>
      )}
    </>
  );
}
