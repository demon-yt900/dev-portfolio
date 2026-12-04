"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useEco } from "@/components/ecosystem/EcosystemShell";

type Line = { type: "input" | "output" | "error" | "system"; text: string };

const BOOT: Line[] = [
  { type: "system", text: "DEV ECOSYSTEM v1.0 — safe browser terminal" },
  { type: "output", text: "Type `help` to see commands. Nothing here touches a real shell." },
  { type: "output", text: "" },
];

const COMMANDS = [
  "help",
  "about",
  "projects",
  "skills",
  "contact",
  "github",
  "tools",
  "open",
  "theme",
  "ls",
  "whoami",
  "pwd",
  "date",
  "echo",
  "neofetch",
  "clear",
];

const ROUTES: Record<string, string> = {
  tools: "/tools",
  studio: "/studio",
  playground: "/playground",
  ai: "/ai",
  universe: "/universe",
  creative: "/creative",
  api: "/api-lab",
  dashboard: "/dashboard",
  knowledge: "/knowledge",
  qr: "/qr",
  settings: "/settings",
  home: "/",
  portfolio: "/",
};

function linkify(text: string) {
  const parts = text.split(/(https?:\/\/[^\s]+|[\w.+-]+@[\w.-]+\.[a-z]{2,})/gi);
  return parts.map((part, index) => {
    if (/^https?:\/\//i.test(part)) {
      return <a key={index} href={part} target="_blank" rel="noreferrer">{part}</a>;
    }
    if (/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(part)) {
      return <a key={index} href={`mailto:${part}`}>{part}</a>;
    }
    return <span key={index}>{part}</span>;
  });
}

export default function Terminal() {
  const router = useRouter();
  const { update, settings, toast } = useEco();
  const [lines, setLines] = useState<Line[]>(BOOT);
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timers = [
      setTimeout(() => setLines((prev) => [...prev, { type: "output", text: "Loading portfolio index…" }]), 250),
      setTimeout(() => setLines((prev) => [...prev, { type: "output", text: "✓ tools · ✓ studio · ✓ playground · ✓ api lab · ✓ knowledge" }]), 700),
      setTimeout(() => setLines((prev) => [...prev, { type: "output", text: "" }]), 1000),
    ];
    return () => timers.forEach(clearTimeout);
  }, []);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight, behavior: "smooth" });
  }, [lines]);

  const add = (next: Line[]) => setLines((prev) => [...prev, ...next]);

  const run = (raw: string) => {
    const command = raw.trim();
    if (!command) return;
    add([{ type: "input", text: command }]);
    setHistory((prev) => [command, ...prev.filter((item) => item !== command)].slice(0, 40));
    setHistoryIndex(-1);
    setInput("");

    const [name, ...args] = command.split(/\s+/);
    const arg = args.join(" ").toLowerCase();

    switch (name.toLowerCase()) {
      case "help":
        add([
          { type: "output", text: "Available commands:" },
          { type: "output", text: "  about      who Dev is" },
          { type: "output", text: "  projects   flagship builds" },
          { type: "output", text: "  skills     tools and technologies" },
          { type: "output", text: "  contact    email + socials" },
          { type: "output", text: "  github     repository link" },
          { type: "output", text: "  tools      list ecosystem modules" },
          { type: "output", text: "  open <x>   navigate (tools, studio, ai, universe…)" },
          { type: "output", text: "  theme      cycle light / dark / hybrid" },
          { type: "output", text: "  ls, whoami, pwd, date, echo, neofetch, clear" },
          { type: "output", text: "" },
          { type: "output", text: "Easter eggs: sudo, coffee, matrix, konami" },
        ]);
        break;
      case "about":
        add([
          { type: "output", text: "Dev — software, web and app developer." },
          { type: "output", text: "Builds AI products, Telegram bots and web experiences." },
          { type: "output", text: "Tagline: Always dream beyond your means." },
        ]);
        break;
      case "projects":
        add([
          { type: "output", text: "Gemi 2.0 — personal AI playground focused on prompt design and chat UX." },
          { type: "output", text: "INDFood — Telegram bots handling orders, menus and support." },
          { type: "output", text: "Dev Ecosystem — this workspace: 20 tools, binary art, playground, AI lab." },
        ]);
        break;
      case "skills":
        add([
          { type: "output", text: "Languages: JavaScript, Python, HTML / CSS" },
          { type: "output", text: "Web & apps: React, Next.js, Node.js, REST APIs" },
          { type: "output", text: "AI / ML: LLMs, prompt engineering, agents, model tuning" },
          { type: "output", text: "Bots: Telegram API, automation, integrations, deployments" },
        ]);
        break;
      case "contact":
        add([
          { type: "output", text: "Email: devdeveloper349@gmail.com" },
          { type: "output", text: "Instagram: https://instagram.com/_dev.91_" },
        ]);
        break;
      case "github":
        add([{ type: "output", text: "https://github.com/demon-yt900" }]);
        break;
      case "tools":
        add([
          { type: "output", text: "tools      20 local utilities" },
          { type: "output", text: "studio     binary / ASCII / matrix art" },
          { type: "output", text: "playground sandboxed HTML/CSS/JS" },
          { type: "output", text: "ai         Gemini portfolio assistant" },
          { type: "output", text: "universe   canvas galaxy + solar system" },
          { type: "output", text: "creative   image, colour, favicon, QR scanner" },
          { type: "output", text: "api        SSRF-guarded REST tester" },
          { type: "output", text: "knowledge  engineering notes" },
          { type: "output", text: "dashboard  real data command center" },
        ]);
        break;
      case "open": {
        const target = ROUTES[arg];
        if (!target) {
          add([{ type: "error", text: `Unknown route: ${arg || "(empty)"}. Try open tools.` }]);
        } else {
          add([{ type: "system", text: `Opening ${target}…` }]);
          router.push(target);
        }
        break;
      }
      case "theme": {
        const next = settings.theme === "light" ? "dark" : settings.theme === "dark" ? "hybrid" : "light";
        update({ theme: next });
        add([{ type: "system", text: `Theme → ${next}` }]);
        break;
      }
      case "ls":
        add([{ type: "output", text: "about  projects  skills  contact  tools  studio  playground  ai  universe  knowledge  dashboard" }]);
        break;
      case "whoami":
        add([{ type: "output", text: "guest@dev-ecosystem — curious visitor with good taste" }]);
        break;
      case "pwd":
        add([{ type: "output", text: "/home/dev/ecosystem" }]);
        break;
      case "date":
        add([{ type: "output", text: new Date().toString() }]);
        break;
      case "echo":
        add([{ type: "output", text: arg || "" }]);
        break;
      case "neofetch":
        add([
          { type: "output", text: "        ✦        dev@ecosystem" },
          { type: "output", text: "      ✦   ✦      ----------------" },
          { type: "output", text: "    ✦  DEV  ✦    OS: Browser / Next.js" },
          { type: "output", text: "      ✦   ✦      Shell: safe simulation" },
          { type: "output", text: "        ✦        Theme: " + settings.theme },
          { type: "output", text: "                 Modules: 12" },
          { type: "output", text: "                 Tracking: 0" },
        ]);
        break;
      case "clear":
        setLines([]);
        break;
      case "sudo":
        add([{ type: "error", text: "Nice try. This terminal has no shell, no filesystem and no root." }]);
        break;
      case "coffee":
        add([
          { type: "output", text: "      ( (" },
          { type: "output", text: "       ) )" },
          { type: "output", text: "    ........" },
          { type: "output", text: "    |      |]" },
          { type: "output", text: "    \\      /" },
          { type: "output", text: "     `----'" },
          { type: "output", text: "Chai is better. ☕" },
        ]);
        break;
      case "matrix":
        add([{ type: "system", text: "Wake up, Neo… opening the Binary Studio." }]);
        setTimeout(() => router.push("/studio"), 500);
        break;
      case "konami":
        add([{ type: "system", text: "↑ ↑ ↓ ↓ ← → ← → B A — party mode is on the portfolio home." }]);
        break;
      default:
        add([{ type: "error", text: `command not found: ${name}. Type help.` }]);
    }
  };

  const suggestions = input.trim()
    ? COMMANDS.filter((command) => command.startsWith(input.trim().toLowerCase())).slice(0, 5)
    : ["help", "projects", "open tools", "theme"];

  return (
    <div className="term-page">
      <div className="term" onClick={() => inputRef.current?.focus()}>
        <div className="term-bar">
          <span className="term-dot red" />
          <span className="term-dot yellow" />
          <span className="term-dot green" />
          <em>dev@ecosystem: ~</em>
          <span className="term-live">● simulated</span>
        </div>

        <div className="term-body" ref={bodyRef} role="log" aria-live="polite">
          {lines.map((line, index) => (
            <div key={index} className={`term-line ${line.type}`}>
              {line.type === "input" ? (
                <>
                  <span className="term-prompt">dev@ecosystem:~$</span>
                  <span>{line.text}</span>
                </>
              ) : (
                <span>{line.text ? linkify(line.text) : "\u00a0"}</span>
              )}
            </div>
          ))}

          <form
            className="term-input-row"
            onSubmit={(event) => {
              event.preventDefault();
              run(input);
            }}
          >
            <span className="term-prompt">dev@ecosystem:~$</span>
            <input
              ref={inputRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  const next = Math.min(history.length - 1, historyIndex + 1);
                  if (history[next] !== undefined) {
                    setHistoryIndex(next);
                    setInput(history[next]);
                  }
                } else if (event.key === "ArrowDown") {
                  event.preventDefault();
                  const next = historyIndex - 1;
                  setHistoryIndex(next);
                  setInput(next >= 0 ? history[next] || "" : "");
                }
              }}
              aria-label="Terminal command"
              autoComplete="off"
              spellCheck={false}
            />
          </form>
        </div>

        <div className="term-suggestions">
          <span>try</span>
          {suggestions.map((suggestion) => (
            <button key={suggestion} type="button" onClick={() => { setInput(suggestion); inputRef.current?.focus(); }}>
              {suggestion}
            </button>
          ))}
          <button type="button" className="term-clear" onClick={() => { setLines([]); toast("Terminal cleared"); }}>clear</button>
        </div>
      </div>

      <div className="term-side">
        <div className="term-side-card">
          <span className="eco-kicker">Commands</span>
          <h2>Keyboard first.</h2>
          <p>↑ / ↓ walks through history. Tab is not bound, so browser navigation stays predictable.</p>
          <div className="term-keys">
            <span><kbd>↑</kbd><kbd>↓</kbd> history</span>
            <span><kbd>↵</kbd> run</span>
            <span><kbd>clear</kbd> reset</span>
          </div>
        </div>
        <div className="term-side-card">
          <span className="eco-kicker">Safety</span>
          <h2>No real shell.</h2>
          <p>
            This is a browser-only command simulation. It cannot read files, run
            system commands or access a server. <code>sudo</code> is a joke, not a
            vulnerability.
          </p>
        </div>
      </div>
    </div>
  );
}
