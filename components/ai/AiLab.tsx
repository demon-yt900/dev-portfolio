"use client";

import {
  useEffect,
  useRef,
  useState,
} from "react";
import { useEco } from "@/components/ecosystem/EcosystemShell";
import { renderMarkdown } from "@/lib/markdown";
import {
  ASSISTANT_MODES,
  PORTFOLIO_SUGGESTIONS,
  type AssistantMode,
} from "@/lib/assistant-config";

type Message = { role: "user" | "assistant"; content: string };
type Session = { id: string; title: string; messages: Message[]; updated: number };
type Status = "checking" | "ready" | "missing" | "error";
type AuthUser = { name: string; email: string; picture: string | null };
type Quota = {
  limit: number;
  used: number;
  remaining: number;
  resetAt: number;
  resetAtIso: string;
  dayKey: string;
  timezone: string;
};

const SESSION_KEY = "dev-portfolio-ai-sessions";
const QUOTA_MESSAGE =
  "You have used all your free questions for today. Come back tomorrow to continue chatting!";

function quotaFromHeaders(response: Response): Quota | null {
  const limit = Number(response.headers.get("x-ai-quota-limit"));
  const used = Number(response.headers.get("x-ai-quota-used"));
  const remaining = Number(response.headers.get("x-ai-quota-remaining"));
  const resetAt = Number(response.headers.get("x-ai-quota-reset"));
  if (!Number.isFinite(limit) || !Number.isFinite(remaining) || !Number.isFinite(resetAt)) {
    return null;
  }
  const timezone = response.headers.get("x-ai-quota-timezone") || "Asia/Kolkata";
  const dayKey = response.headers.get("x-ai-quota-day") || "";
  return {
    limit,
    used: Number.isFinite(used) ? used : Math.max(0, limit - remaining),
    remaining,
    resetAt,
    resetAtIso: new Date(resetAt).toISOString(),
    dayKey,
    timezone,
  };
}

function remainingLabel(quota: Quota | null): string {
  if (!quota) return "Questions remaining: —";
  if (quota.remaining <= 0) return `Daily limit reached: 0/${quota.limit}`;
  return `Questions remaining: ${quota.remaining}/${quota.limit}`;
}

export default function AiLab() {
  const { toast } = useEco();
  const [status, setStatus] = useState<Status>("checking");
  const [statusNote, setStatusNote] = useState("");
  const [model, setModel] = useState("");
  const [mode, setMode] = useState<AssistantMode>("chat");
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [quota, setQuota] = useState<Quota | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const checkStatus = async () => {
    setStatus("checking");
    try {
      const response = await fetch("/api/ai/status", { cache: "no-store" });
      const data = (await response.json()) as {
        configured?: boolean;
        authRequired?: boolean;
        user?: AuthUser | null;
        model?: string | null;
        note?: string;
        quota?: Quota;
      };
      setAuthRequired(Boolean(data.authRequired));
      setUser(data.user ?? null);
      if (data.configured) {
        setStatus("ready");
        setModel(data.model || "Gemini");
        setStatusNote(data.note || "");
      } else {
        setStatus("missing");
        setModel("");
        setStatusNote(data.note || "");
      }
      if (data.quota) setQuota(data.quota);
    } catch {
      setStatus("error");
      setStatusNote("Could not reach the assistant status endpoint.");
    }
  };

  useEffect(() => {
    void checkStatus();
    try {
      const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || "[]") as Session[];
      if (Array.isArray(saved)) setSessions(saved.slice(0, 20));
    } catch {
      /* ignore corrupt history */
    }
  }, []);

  useEffect(() => {
    const box = messagesRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [messages, busy]);

  const currentMode = ASSISTANT_MODES.find((item) => item.id === mode) || ASSISTANT_MODES[0];

  const saveSession = (thread: Message[]) => {
    if (!thread.length) return;
    const firstUser = thread.find((message) => message.role === "user")?.content || "Untitled chat";
    const id = `${firstUser.slice(0, 28)}-${thread.length}`;
    setSessions((prev) => {
      const next = [
        { id, title: firstUser.slice(0, 64), messages: thread, updated: Date.now() },
        ...prev.filter((session) => session.id !== id),
      ].slice(0, 20);
      try {
        localStorage.setItem(SESSION_KEY, JSON.stringify(next));
      } catch {
        /* ignore quota errors */
      }
      return next;
    });
  };

  const stop = () => {
    abortRef.current?.abort();
    setBusy(false);
  };

  const send = async (override?: string) => {
    const text = (override ?? prompt).trim();
    if (!text || busy) return;
    if (status !== "ready") {
      setError("The portfolio assistant is not configured yet. Add GEMINI_API_KEY on the server.");
      return;
    }
    if (quota && quota.remaining <= 0) {
      setError(QUOTA_MESSAGE);
      return;
    }

    setError("");
    const userMessage: Message = { role: "user", content: text };
    const thread = [...messages, userMessage];
    setMessages(thread);
    setPrompt("");
    setBusy(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, messages: thread }),
        signal: controller.signal,
      });

      const nextQuota = quotaFromHeaders(response);
      if (nextQuota) setQuota(nextQuota);

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as {
          error?: string;
          code?: string;
          quota?: Quota;
        } | null;
        if (data?.quota) setQuota(data.quota);
        if (data?.code === "quota_exhausted") {
          setError(QUOTA_MESSAGE);
        } else {
          setError(data?.error || `Request failed with HTTP ${response.status}.`);
        }
        setMessages((prev) => prev.filter((_, index) => index !== prev.length - 1));
        return;
      }

      const assistantMessage: Message = { role: "assistant", content: "" };
      setMessages((prev) => [...prev, assistantMessage]);

      const reader = response.body?.getReader();
      if (!reader) throw new Error("The assistant returned an empty stream.");
      const decoder = new TextDecoder();
      let streamed = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        streamed += chunk;
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last?.role === "assistant") next[next.length - 1] = { ...last, content: last.content + chunk };
          return next;
        });
      }

      const finalThread = [...thread, { role: "assistant" as const, content: streamed }].filter(
        (message) => message.role !== "assistant" || message.content.trim()
      );
      setMessages(finalThread);
      saveSession(finalThread);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        toast("Generation stopped");
      } else {
        const message = err instanceof Error ? err.message : "Something went wrong.";
        setError(message);
        setMessages((prev) =>
          prev.filter(
            (item, index) => !(index === prev.length - 1 && item.role === "assistant" && !item.content)
          )
        );
        void checkStatus();
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const copy = async (content: string, index: number) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(index);
      window.setTimeout(() => setCopied(null), 1600);
      toast("Answer copied");
    } catch {
      window.prompt("Copy this answer:", content);
    }
  };

  const loadSession = (session: Session) => {
    setMessages(session.messages);
    setError("");
  };

  const signOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setUser(null);
      await checkStatus();
      toast("Signed out");
    } catch {
      toast("Could not sign out");
    }
  };

  const exhausted = Boolean(quota && quota.remaining <= 0);
  const needsLogin = authRequired && !user;

  return (
    <div className="ai">
      <div className="ai-statusbar">
        <div className={`ai-status ai-status-${status}`}>
          <i />
          <span>
            {status === "checking"
              ? "Checking Gemini…"
              : status === "ready"
              ? `Gemini ready · ${model}`
              : status === "missing"
              ? "Gemini not configured"
              : "Status check failed"}
          </span>
        </div>
        <div className="ai-status-actions">
          {user && (
            <span className="ai-quota-pill" title={user.email}>
              {user.name}
            </span>
          )}
          <span className={`ai-quota-pill${exhausted ? " is-empty" : ""}`} aria-live="polite">
            {remainingLabel(quota)}
          </span>
          {needsLogin && (
            <a href="/api/auth/google" className="eco-btn eco-btn-primary">
              Sign in with Google
            </a>
          )}
          {user && (
            <button type="button" className="eco-btn eco-btn-ghost" onClick={() => void signOut()}>
              Sign out
            </button>
          )}
          <button type="button" className="eco-btn eco-btn-ghost" onClick={() => void checkStatus()}>
            Refresh quota
          </button>
        </div>
      </div>

      {status !== "ready" && (
        <div className="ai-config">
          <div>
            <span className="eco-kicker">Honest state</span>
            <h2>No fake AI answers.</h2>
            <p>
              {status === "missing"
                ? "The portfolio assistant streams real answers from Google Gemini. No Gemini key is configured on this deployment, so the send button stays disabled."
                : status === "error"
                ? statusNote
                : "Checking the server environment for a Gemini key."}
            </p>
            {status === "missing" && (
              <p className="ai-config-note">
                The assistant is scoped to Dev and this website. It is not a general-purpose chatbot.
              </p>
            )}
          </div>
          <div className="ai-config-code">
            <span>Server environment</span>
            <pre>{`GEMINI_API_KEY=your_key
GEMINI_MODEL=gemini-3.1-flash-lite
# optional safeguards
AI_MAX_OUTPUT_TOKENS=1200
AI_GLOBAL_DAILY_LIMIT=500`}</pre>
            <small>
              Add these in Vercel → Project → Settings → Environment Variables.
              The key never reaches the browser. The status endpoint only reports
              whether it exists.
            </small>
          </div>
        </div>
      )}

      <div className="ai-grid">
        <aside className="ai-modes">
          <span className="ai-side-label">Ask about</span>
          {ASSISTANT_MODES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`ai-mode${mode === item.id ? " is-active" : ""}`}
              onClick={() => {
                setMode(item.id);
                setError("");
                inputRef.current?.focus();
              }}
            >
              <b>{item.id === "chat" ? "✦" : item.id === "about" ? "◉" : item.id === "projects" ? "◆" : item.id === "features" ? "▦" : "✉"}</b>
              <span>
                <strong>{item.label}</strong>
                <small>{item.hint}</small>
              </span>
            </button>
          ))}

          <div className="ai-history">
            <div className="ai-history-head">
              <span className="ai-side-label">Recent chats</span>
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setError("");
                }}
              >
                New
              </button>
            </div>
            {sessions.length === 0 && <p className="ai-history-empty">Saved conversations appear here. Clearing a chat does not reset your daily questions.</p>}
            {sessions.map((session) => (
              <button key={session.id} type="button" className="ai-history-item" onClick={() => loadSession(session)}>
                <span>{session.title}</span>
                <em>{new Date(session.updated).toLocaleDateString()}</em>
              </button>
            ))}
          </div>
        </aside>

        <section className="ai-chat">
          <header className="ai-chat-head">
            <div>
              <span className="ai-chat-mode">
                {currentMode.label} · {quota ? `${quota.limit} questions/day` : "daily questions"}
              </span>
              <h2>{mode === "chat" ? "Dev's Portfolio Assistant" : currentMode.label}</h2>
            </div>
            {busy && <button type="button" className="eco-btn" onClick={stop}>■ Stop</button>}
          </header>

          <div className="ai-messages" aria-live="polite" ref={messagesRef}>
            {messages.length === 0 && (
              <div className="ai-welcome">
                <span className="ai-welcome-icon">✦</span>
                <h3>Hi! I&apos;m Dev&apos;s portfolio assistant.</h3>
                <p>
                  Ask me about the developer, projects, skills, technologies and
                  anything available on this website. Your daily questions are
                  limited and enforced by the server.
                </p>
                <div className="ai-suggestions">
                  {PORTFOLIO_SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => void send(suggestion)}
                      disabled={busy || status !== "ready" || exhausted}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
                <small className="ai-welcome-note">
                  Portfolio questions only. Planning a project? Share your email or
                  Instagram and the server notifies Dev.
                </small>
              </div>
            )}

            {messages.map((message, index) => {
              const streaming = busy && index === messages.length - 1 && message.role === "assistant";
              return (
                <div key={index} className={`ai-message ${message.role}`}>
                  <span className="ai-avatar">{message.role === "user" ? "you" : "ai"}</span>
                  <div className="ai-message-body">
                    {message.role === "assistant" && !streaming ? (
                      <div className="ai-markdown" dangerouslySetInnerHTML={{ __html: renderMarkdown(message.content) }} />
                    ) : (
                      <p className="ai-plain">
                        {message.content || (streaming ? "Thinking…" : "")}
                      </p>
                    )}
                    {message.role === "assistant" && streaming && !message.content && (
                      <span className="ai-typing" aria-label="Assistant is typing">
                        <i /><i /><i />
                      </span>
                    )}
                    {message.role === "assistant" && !streaming && message.content && (
                      <div className="ai-message-actions">
                        <button type="button" onClick={() => void copy(message.content, index)}>
                          {copied === index ? "Copied ✓" : "Copy answer"}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {error && <div className="eco-error ai-error">{error}</div>}

          {needsLogin && (
            <div className="ai-limit-banner" role="status">
              <strong>Sign in with Google to chat</strong>
              <span>
                Your 20 daily questions stay linked to your Google account and reset after 1 day.{" "}
                <a href="/api/auth/google" style={{ textDecoration: "underline", fontWeight: 600 }}>
                  Continue with Google →
                </a>
              </span>
            </div>
          )}

          {exhausted && (
            <div className="ai-limit-banner" role="status">
              <strong>Daily limit reached: 0/{quota?.limit ?? 0}</strong>
              <span>{QUOTA_MESSAGE}</span>
            </div>
          )}

          <div className="ai-composer">
            <textarea
              ref={inputRef}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send();
                }
              }}
              placeholder={
                needsLogin
                  ? "Sign in with Google above to ask questions."
                  : exhausted
                  ? "Daily limit reached — come back tomorrow."
                  : "Ask about Dev, his projects, skills or this website…"
              }
              aria-label="Ask the portfolio assistant"
              rows={3}
              disabled={needsLogin || exhausted || status !== "ready"}
            />
            <div className="ai-composer-foot">
              <span>
                {quota
                  ? `Resets at midnight ${quota.timezone} · server-enforced`
                  : "Daily free questions · server-enforced"}
              </span>
              <button
                type="button"
                className="eco-btn eco-btn-primary"
                onClick={() => void send()}
                disabled={busy || !prompt.trim() || status !== "ready" || exhausted || needsLogin}
              >
                {busy ? "Streaming…" : "Send ↗"}
              </button>
            </div>
          </div>
        </section>
      </div>

      <p className="ai-note">
        Answers come from Google Gemini using a verified portfolio knowledge base.
        The assistant can be wrong; verify important details. Chat history stays in
        this browser. Your 5-question quota is stored on the server and is not reset
        by refreshing, opening another tab or clearing this chat.
      </p>
    </div>
  );
}
