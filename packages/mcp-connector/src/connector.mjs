/**
 * @byo-ai/mcp-connector — Outbound WSS Local MCP Connector
 *
 * Security invariants:
 * - Initiates outbound `wss://` only (no inbound port required).
 * - Spawns local MCP server with `shell: false` (no arbitrary shell interpolation).
 * - Never logs pairing tokens or session secrets.
 * - Reconnects with exponential backoff and bounded max retries.
 */

import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import readline from "node:readline";

export const ALLOWED_MCP_METHODS = new Set([
  "initialize",
  "notifications/initialized",
  "tools/list",
  "tools/call",
  "ping",
]);

export function redactToken(text, secrets = []) {
  let out = String(text || "");
  for (const s of secrets) {
    const trimmed = String(s || "").trim();
    if (trimmed.length >= 6 && out.includes(trimmed)) {
      out = out.split(trimmed).join("[REDACTED]");
    }
  }
  return out;
}

export function validateRelayWssUrl(rawUrl) {
  const url = new URL(rawUrl);
  if (url.protocol !== "wss:") {
    throw new Error("Local MCP connector requires a wss:// relay URL.");
  }
  return url.toString();
}

export function calculateBackoffMs(attempt, maxRetries = 5, baseMs = 1000, maxMs = 30000) {
  if (attempt < 0 || attempt >= maxRetries) return null;
  const exp = Math.min(maxMs, baseMs * 2 ** attempt);
  const jitter = Math.round(exp * 0.2);
  return Math.min(maxMs, exp + jitter);
}

export function parseCliArgs(argv) {
  const args = { url: "", token: "", command: "", commandArgs: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--url" && argv[i + 1]) {
      args.url = argv[++i];
    } else if (a === "--token" && argv[i + 1]) {
      args.token = argv[++i];
    } else if (a === "--cmd" && argv[i + 1]) {
      args.command = argv[++i];
    } else if (a === "--") {
      args.commandArgs = argv.slice(i + 1);
      break;
    }
  }
  return args;
}

export class LocalMcpConnector {
  constructor(opts) {
    this.relayUrl = validateRelayWssUrl(opts.relayUrl);
    this.pairingToken = String(opts.pairingToken || "").trim();
    this.command = String(opts.command || "").trim();
    this.commandArgs = Array.isArray(opts.commandArgs) ? opts.commandArgs : [];
    this.maxRetries = opts.maxRetries ?? 5;
    this.WebSocketImpl = opts.WebSocketImpl || globalThis.WebSocket;
    this.spawnImpl = opts.spawnImpl || spawn;
    this.onLog = opts.onLog || (() => {});

    this.ws = null;
    this.child = null;
    this.sessionId = null;
    this.sessionSecret = null;
    this.connectionId = null;
    this.closedByUser = false;
    this.retryAttempt = 0;
  }

  startLocalProcess() {
    if (!this.command) {
      throw new Error("Local MCP server command (--cmd) is required.");
    }
    this.child = this.spawnImpl(this.command, this.commandArgs, {
      stdio: ["pipe", "pipe", "pipe"],
      shell: false,
    });

    const rl = readline.createInterface({ input: this.child.stdout });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed || !this.ws || this.ws.readyState !== 1) return;
      try {
        const rpc = JSON.parse(trimmed);
        this.sendRelayFrame("mcp_response", rpc);
      } catch {
        this.onLog("warn", "Ignored non-JSON stdout line from local MCP process.");
      }
    });

    this.child.on("exit", (code) => {
      this.onLog("info", `Local MCP process exited with code ${code ?? "null"}.`);
      if (!this.closedByUser) {
        this.shutdown();
      }
    });
  }

  sendRelayFrame(type, payload) {
    if (!this.ws || this.ws.readyState !== 1) return;
    this.ws.send(
      JSON.stringify({
        messageId: randomUUID(),
        type,
        sessionId: this.sessionId || "pending",
        connectionId: this.connectionId || "pending",
        timestamp: Date.now(),
        payload,
      })
    );
  }

  connect() {
    if (!this.WebSocketImpl) {
      throw new Error("WebSocket implementation not available (requires Node >= 22).");
    }
    if (!this.child) {
      this.startLocalProcess();
    }

    const ws = new this.WebSocketImpl(this.relayUrl);
    this.ws = ws;

    ws.addEventListener("open", () => {
      this.retryAttempt = 0;
      if (this.sessionId && this.sessionSecret) {
        this.sendRelayFrame("auth_session", { sessionSecret: this.sessionSecret });
      } else {
        this.sendRelayFrame("pair_hello", { pairingToken: this.pairingToken });
      }
      this.onLog("info", "Connected to BYO AI outbound WSS relay.");
    });

    ws.addEventListener("message", (event) => {
      try {
        const frame = JSON.parse(String(event.data || ""));
        if (frame.type === "auth_session" && frame.payload) {
          this.sessionId = frame.payload.sessionId;
          this.sessionSecret = frame.payload.sessionSecret;
          this.connectionId = frame.payload.connectionId;
          this.pairingToken = ""; // Discard single-use pairing token from memory
        } else if (frame.type === "mcp_request" && frame.payload && this.child?.stdin) {
          const method = String(frame.payload.method || "");
          if (!ALLOWED_MCP_METHODS.has(method)) {
            this.sendRelayFrame("error", {
              code: "METHOD_NOT_ALLOWED",
              message: `MCP method "${method}" is not authorized.`,
            });
            return;
          }
          this.child.stdin.write(`${JSON.stringify(frame.payload)}\n`);
        } else if (frame.type === "ping") {
          this.sendRelayFrame("pong", {});
        }
      } catch (err) {
        const safe = redactToken(
          err instanceof Error ? err.message : "Invalid relay message",
          [this.pairingToken, this.sessionSecret]
        );
        this.onLog("error", safe);
      }
    });

    ws.addEventListener("close", () => {
      if (this.closedByUser) return;
      const delay = calculateBackoffMs(this.retryAttempt, this.maxRetries);
      if (delay === null) {
        this.onLog("error", "Max WSS reconnect attempts reached. Shutting down.");
        this.shutdown();
        return;
      }
      this.retryAttempt += 1;
      this.onLog("warn", `WSS disconnected. Reconnecting in ${delay}ms...`);
      setTimeout(() => {
        if (!this.closedByUser) this.connect();
      }, delay);
    });
  }

  shutdown() {
    this.closedByUser = true;
    try {
      this.ws?.close();
    } catch {}
    try {
      this.child?.kill("SIGTERM");
    } catch {}
  }
}
