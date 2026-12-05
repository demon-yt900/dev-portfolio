"use client";

import Link from "next/link";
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
import TaskProgressPanel, { type TaskStep } from "./TaskProgressPanel";

type Message = {
  id?: string;
  role: "user" | "assistant";
  content: string;
  status?: "complete" | "partial" | "error";
  turnId?: string;
  clientRequestId?: string;
  taskSteps?: TaskStep[];
  overallPercent?: number;
};

type Session = {
  id: string;
  title: string;
  messages: Message[];
  updated: number;
  version?: number;
};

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

function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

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

export default function AiLab() {
  const { toast } = useEco();
  const [status, setStatus] = useState<Status>("checking");
  const [statusNote, setStatusNote] = useState("");
  const [model, setModel] = useState("");
  const [mode, setMode] = useState<AssistantMode>("chat");
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>(() => makeId());
  const [sessions, setSessions] = useState<Session[]>([]);
  const [quota, setQuota] = useState<Quota | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);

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
      if (Array.isArray(saved)) {
        const migrated = saved.slice(0, 20).map((s) => ({
          ...s,
          id: s.version === 2 ? s.id : s.id || makeId(),
          version: 2,
          messages: Array.isArray(s.messages)
            ? s.messages.map((m) => ({
                ...m,
                id: m.id || makeId(),
                status: m.status || "complete",
              }))
            : [],
        }));
        setSessions(migrated);
      }
    } catch {
      /* ignore corrupt history */
    }

    // Prefill question if navigated from "Ask me Questions" strip (/ai?q=...)
    try {
      const q = new URLSearchParams(window.location.search).get("q")?.trim();
      if (q) {
        setPrompt(q.slice(0, 1000));
        window.setTimeout(() => inputRef.current?.focus(), 120);
      }
    } catch {
      /* ignore URL parsing issues */
    }
  }, []);

  useEffect(() => {
    const box = messagesRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [messages, busy]);

  // Auto-resize composer textarea
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(136, Math.max(24, el.scrollHeight))}px`;
  }, [prompt]);

  const currentMode = ASSISTANT_MODES.find((item) => item.id === mode) || ASSISTANT_MODES[0];

  const saveSession = (thread: Message[], sessionId = activeSessionId) => {
    if (!thread.length) return;
    const firstUser = thread.find((message) => message.role === "user")?.content || "Untitled chat";
    setSessions((prev) => {
      const next = [
        {
          id: sessionId,
          title: firstUser.slice(0, 64),
          messages: thread,
          updated: Date.now(),
          version: 2,
        },
        ...prev.filter((session) => session.id !== sessionId),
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

  const send = async (
    override?: string,
    retryOpts?: { assistantIndex: number; action: "retry" | "continue" }
  ) => {
    if (busy) return;
    if (status !== "ready") {
      setError("The portfolio assistant is not configured yet. Add GEMINI_API_KEY on the server.");
      return;
    }
    if (quota && quota.remaining <= 0) {
      setError(QUOTA_MESSAGE);
      return;
    }

    setError("");
    setAttachOpen(false);
    let thread: Message[];
    let targetAssistantIdx: number;
    let turnId: string;
    let clientRequestId: string;
    let attemptId: string;
    let continuePartial = "";

    if (retryOpts) {
      const existingAssistant = messages[retryOpts.assistantIndex];
      const baseThread = messages.slice(0, retryOpts.assistantIndex);
      const lastUser = [...baseThread].reverse().find((m) => m.role === "user");
      turnId = existingAssistant?.turnId || lastUser?.turnId || makeId();
      attemptId = makeId();
      clientRequestId = makeId();
      if (retryOpts.action === "continue" && existingAssistant?.content) {
        continuePartial = existingAssistant.content;
      }
      thread = baseThread;
      targetAssistantIdx = retryOpts.assistantIndex;
      const updatedMessages: Message[] = [
        ...baseThread,
        {
          id: existingAssistant?.id || makeId(),
          role: "assistant",
          content: continuePartial,
          status: "partial",
          turnId,
          clientRequestId,
        },
        ...messages.slice(retryOpts.assistantIndex + 1),
      ];
      setMessages(updatedMessages);
      saveSession(updatedMessages);
    } else {
      const text = (override ?? prompt).trim();
      if (!text) return;
      turnId = makeId();
      clientRequestId = makeId();
      attemptId = makeId();
      const userMessage: Message = {
        id: makeId(),
        role: "user",
        content: text,
        turnId,
        status: "complete",
      };
      thread = [...messages, userMessage];
      targetAssistantIdx = thread.length;
      const initialMessages: Message[] = [
        ...thread,
        {
          id: makeId(),
          role: "assistant",
          content: "",
          status: "partial",
          turnId,
          clientRequestId,
        },
      ];
      setMessages(initialMessages);
      saveSession(initialMessages);
      setPrompt("");
    }

    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;

    const updateAssistant = (updater: (prev: Message) => Message, persist = false) => {
      setMessages((prev) => {
        const next = [...prev];
        const current = next[targetAssistantIdx];
        if (current?.role === "assistant") {
          next[targetAssistantIdx] = updater(current);
        }
        if (persist) saveSession(next);
        return next;
      });
    };

    try {
      const apiMessages = thread.map(({ role, content }) => ({ role, content }));
      const response = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          messages: apiMessages,
          clientRequestId,
          turnId,
          attemptId,
          streamFormat: "ndjson",
          ...(continuePartial ? { continueFrom: { partialText: continuePartial } } : {}),
        }),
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
        const msg =
          data?.code === "quota_exhausted"
            ? QUOTA_MESSAGE
            : data?.error || `Request failed with HTTP ${response.status}.`;
        setError(msg);
        updateAssistant(
          (cur) => ({
            ...cur,
            status: cur.content ? "partial" : "error",
          }),
          true
        );
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error("The assistant returned an empty stream.");
      const decoder = new TextDecoder();
      let buffer = "";
      let streamError = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const evt = JSON.parse(trimmed) as {
              type?: string;
              text?: string;
              error?: string;
              steps?: TaskStep[];
              overallPercent?: number;
            };
            if (evt.type === "delta" && typeof evt.text === "string") {
              updateAssistant((cur) => ({
                ...cur,
                content: cur.content + evt.text,
                status: "partial",
              }));
            } else if (evt.type === "task_progress" && Array.isArray(evt.steps)) {
              updateAssistant((cur) => ({
                ...cur,
                taskSteps: evt.steps,
                overallPercent: evt.overallPercent,
              }));
            } else if (evt.type === "partial_error") {
              streamError = evt.error || "Stream interrupted.";
            } else if (evt.type === "done") {
              updateAssistant((cur) => ({ ...cur, status: "complete" }));
            }
          } catch {
            updateAssistant((cur) => ({ ...cur, content: cur.content + trimmed }));
          }
        }
      }

      if (streamError) {
        setError(streamError);
        updateAssistant((cur) => ({ ...cur, status: cur.content ? "partial" : "error" }), true);
      } else {
        updateAssistant((cur) => ({ ...cur, status: "complete" }), true);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        toast("Generation stopped");
        updateAssistant((cur) => ({ ...cur, status: cur.content ? "partial" : "error" }), true);
      } else {
        const message = err instanceof Error ? err.message : "Something went wrong.";
        setError(message);
        updateAssistant((cur) => ({ ...cur, status: cur.content ? "partial" : "error" }), true);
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
    setActiveSessionId(session.id);
    setMessages(session.messages);
    setError("");
    setDrawerOpen(false);
  };

  const startNewChat = () => {
    setActiveSessionId(makeId());
    setMessages([]);
    setError("");
    setDrawerOpen(false);
    inputRef.current?.focus();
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
    <div className="ai-shell">
      {drawerOpen && (
        <div
          className="ai-drawer-backdrop"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar / Mobile Slide-Over Drawer */}
      <aside className={`ai-drawer${drawerOpen ? " is-open" : ""}`} aria-label="Chat history and modes">
        <div className="ai-drawer-top">
          <div className="ai-brand-lockup">
            <span className="ai-brand-dot" aria-hidden="true">✦</span>
            <div>
              <strong>BYO AI</strong>
              <small>Bring Your Own AI · Gemini</small>
            </div>
          </div>
          <button
            type="button"
            className="ai-icon-btn"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close menu"
          >
            ✕
          </button>
        </div>

        <button type="button" className="ai-new-chat-btn" onClick={startNewChat}>
          <span>＋</span> New chat
        </button>

        <div className="ai-drawer-group">
          <span className="ai-drawer-label">Portfolio Modes</span>
          <div className="ai-mode-list">
            {ASSISTANT_MODES.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`ai-mode-pill${mode === item.id ? " is-active" : ""}`}
                onClick={() => {
                  setMode(item.id);
                  setError("");
                  setDrawerOpen(false);
                  inputRef.current?.focus();
                }}
              >
                <strong>{item.label}</strong>
                <small>{item.hint}</small>
              </button>
            ))}
          </div>
        </div>

        <div className="ai-drawer-group ai-drawer-history">
          <span className="ai-drawer-label">Recent Chats</span>
          {sessions.length === 0 ? (
            <p className="ai-history-empty">Your conversations appear here.</p>
          ) : (
            <div className="ai-history-list">
              {sessions.map((session) => (
                <button
                  key={session.id}
                  type="button"
                  className={`ai-history-row${session.id === activeSessionId ? " is-active" : ""}`}
                  onClick={() => loadSession(session)}
                >
                  <span>{session.title}</span>
                  <small>{new Date(session.updated).toLocaleDateString()}</small>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="ai-drawer-foot">
          {user ? (
            <div className="ai-user-row">
              <div className="ai-user-meta">
                <strong>{user.name}</strong>
                <small>{user.email}</small>
              </div>
              <button type="button" className="ai-text-btn" onClick={() => void signOut()}>
                Sign out
              </button>
            </div>
          ) : authRequired ? (
            <a href="/api/auth/google" className="ai-google-btn">
              Continue with Google →
            </a>
          ) : null}
        </div>
      </aside>

      {/* Main Full-Screen Chat Column */}
      <div className="ai-main">
        {/* Top App Header */}
        <header className="ai-topbar">
          <div className="ai-topbar-left">
            <Link href="/" className="ai-icon-btn" aria-label="Back to portfolio" title="Back to portfolio">
              ←
            </Link>
            <button
              type="button"
              className="ai-icon-btn ai-menu-btn"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open chat history and modes"
            >
              ☰
            </button>
            <div className="ai-topbar-title">
              <span className={`ai-live-dot is-${status}`} aria-hidden="true" />
              <div>
                <strong>BYO AI</strong>
                <small>{currentMode.label}{model ? ` · ${model}` : ""}</small>
              </div>
            </div>
          </div>

          <div className="ai-topbar-right">
            <span
              className={`ai-quota-badge${exhausted ? " is-empty" : ""}`}
              title={quota ? `Resets at midnight ${quota.timezone}` : "Daily quota"}
            >
              {quota ? `${quota.remaining}/${quota.limit}` : "—"}
            </span>
            {needsLogin && (
              <a href="/api/auth/google" className="ai-signin-chip">
                Sign in
              </a>
            )}
            <button
              type="button"
              className="ai-icon-btn"
              onClick={startNewChat}
              aria-label="Start new chat"
              title="New chat"
            >
              ＋
            </button>
          </div>
        </header>

        {/* Scrollable Conversation Area */}
        <div className="ai-feed" ref={messagesRef} aria-live="polite">
          {status !== "ready" && (
            <div className="ai-notice-banner">
              <strong>
                {status === "checking"
                  ? "Connecting to Gemini…"
                  : status === "missing"
                  ? "Gemini key not configured"
                  : "Assistant status unavailable"}
              </strong>
              <span>{statusNote || "No simulated answers."}</span>
            </div>
          )}

          {needsLogin && (
            <div className="ai-notice-banner">
              <strong>Sign in with Google to chat</strong>
              <span>
                Signed-in users get {quota?.limit ?? 50} questions/day (resets midnight{" "}
                {quota?.timezone ?? "Asia/Kolkata"}).{" "}
                <a href="/api/auth/google" className="ai-inline-link">
                  Continue with Google →
                </a>
              </span>
            </div>
          )}

          {messages.length === 0 ? (
            <div className="ai-empty-state">
              <div className="ai-emblem" aria-hidden="true">✦</div>
              <h1>Ask BYO AI</h1>
              <p>
                Ask about Dev&apos;s projects, INDFood, Gemi 2.0, tech stack, or tools on this
                website.
              </p>
              <div className="ai-chip-rail">
                {PORTFOLIO_SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="ai-suggestion-chip"
                    onClick={() => void send(suggestion)}
                    disabled={busy || status !== "ready" || exhausted || needsLogin}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="ai-thread">
              {messages.map((message, index) => {
                const streaming =
                  busy && index === messages.length - 1 && message.role === "assistant";
                return (
                  <div key={message.id || index} className={`ai-turn is-${message.role}`}>
                    {message.role === "assistant" && (
                      <span className="ai-turn-avatar" aria-hidden="true">✦</span>
                    )}
                    <div className="ai-turn-content">
                      {message.role === "user" ? (
                        <div className="ai-user-bubble">{message.content}</div>
                      ) : (
                        <>
                          {message.taskSteps && message.taskSteps.length > 0 && (
                            <TaskProgressPanel
                              steps={message.taskSteps}
                              overallPercent={message.overallPercent}
                            />
                          )}
                          {!streaming && message.content ? (
                            <div
                              className="ai-markdown"
                              dangerouslySetInnerHTML={{ __html: renderMarkdown(message.content) }}
                            />
                          ) : (
                            <div className="ai-plain">
                              {message.content || (
                                <span className="ai-typing" aria-label="Assistant is typing">
                                  <i /><i /><i />
                                </span>
                              )}
                            </div>
                          )}
                          {!streaming && (
                            <div className="ai-turn-actions">
                              {message.content && (
                                <button type="button" onClick={() => void copy(message.content, index)}>
                                  {copied === index ? "Copied ✓" : "Copy"}
                                </button>
                              )}
                              {message.status === "partial" && message.content && !exhausted && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void send(undefined, { assistantIndex: index, action: "continue" })
                                  }
                                >
                                  Continue ↻
                                </button>
                              )}
                              {(message.status === "error" || message.status === "partial") &&
                                !exhausted && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void send(undefined, { assistantIndex: index, action: "retry" })
                                    }
                                  >
                                    Retry
                                  </button>
                                )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Fixed Bottom Rounded Composer */}
        <footer className="ai-composer-dock">
          {error && (
            <div className="ai-error-pill" role="alert">
              {error}
            </div>
          )}
          {exhausted && (
            <div className="ai-error-pill" role="status">
              {QUOTA_MESSAGE}
            </div>
          )}

          {attachOpen && (
            <div className="ai-attach-popover" role="dialog" aria-label="Modes and options">
              <div className="ai-attach-modes">
                {ASSISTANT_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`ai-attach-mode${mode === m.id ? " is-active" : ""}`}
                    onClick={() => {
                      setMode(m.id);
                      setAttachOpen(false);
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <p className="ai-attach-note">
                File attachments &amp; MCP workspace tools are part of the upcoming BYO AI
                Development Engine (not yet enabled).
              </p>
            </div>
          )}

          <div className="ai-composer-pill">
            <button
              type="button"
              className="ai-composer-attach"
              onClick={() => setAttachOpen((v) => !v)}
              aria-label="Modes and attachment options"
              title="Switch mode"
            >
              ＋
            </button>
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
                  ? "Sign in with Google to chat…"
                  : exhausted
                  ? "Daily limit reached — come back tomorrow"
                  : "Ask BYO AI anything about this portfolio…"
              }
              aria-label="Message BYO AI"
              rows={1}
              disabled={needsLogin || exhausted || status !== "ready"}
            />
            {busy ? (
              <button
                type="button"
                className="ai-send-circle is-stop"
                onClick={stop}
                aria-label="Stop generating"
                title="Stop"
              >
                ■
              </button>
            ) : (
              <button
                type="button"
                className="ai-send-circle"
                onClick={() => void send()}
                disabled={!prompt.trim() || status !== "ready" || exhausted || needsLogin}
                aria-label="Send message"
                title="Send"
              >
                ↑
              </button>
            )}
          </div>
          <p className="ai-disclaimer">
            BYO AI · Gemini · {quota ? `${quota.remaining}/${quota.limit} left today` : "Server quota"}
          </p>
        </footer>
      </div>
    </div>
  );
}
