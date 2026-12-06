/**
 * @byo-ai/mcp-relay — Authenticated Outbound WSS Relay Server
 *
 * Security invariants:
 * - Zero arbitrary WebSocket proxying: only authorized MCP relay frames are accepted.
 * - Pairing tokens are single-use, short-lived, and stored/compared as SHA-256 hashes.
 * - Reconnects authenticate with timing-safe verified sessionSecretHash.
 * - Strict per-user + per-connection isolation (`${userId}:${connectionId}`).
 * - Replay protection window + payload size limit + per-socket rate limit.
 * - Never logs pairing tokens or session secrets.
 */

import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { attachWsUpgradeHandler } from "./ws-server.mjs";

export const DEFAULT_MAX_PAYLOAD_BYTES = 256 * 1024;
export const DEFAULT_REPLAY_WINDOW_MS = 60_000;
export const DEFAULT_SESSION_TTL_MS = 60 * 60 * 1000;
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 20_000;
export const DEFAULT_IDLE_TIMEOUT_MS = 90_000;

export const ALLOWED_MCP_METHODS = new Set([
  "initialize",
  "notifications/initialized",
  "tools/list",
  "tools/call",
  "ping",
]);

const VALID_FRAME_TYPES = new Set([
  "pair_hello",
  "auth_session",
  "mcp_request",
  "mcp_response",
  "ping",
  "pong",
  "error",
]);

function sha256Hex(value) {
  return createHash("sha256").update(String(value), "utf8").digest("hex");
}

function timingSafeHexEqual(aHex, bHex) {
  const a = Buffer.from(aHex, "hex");
  const b = Buffer.from(bHex, "hex");
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function connKey(userId, connectionId) {
  return `${userId.trim()}:${connectionId.trim()}`;
}

export class McpRelayServer {
  constructor(opts) {
    if (!opts?.store) {
      throw new Error("McpRelayServer requires a pairing/session store.");
    }
    this.store = opts.store;
    this.maxPayloadBytes = opts.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
    this.replayWindowMs = opts.replayWindowMs ?? DEFAULT_REPLAY_WINDOW_MS;
    this.sessionTtlMs = opts.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
    this.heartbeatIntervalMs =
      opts.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    this.idleTimeoutMs = opts.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    this.rateLimitMaxFrames = opts.rateLimitMaxFrames ?? 120;
    this.rateLimitWindowMs = opts.rateLimitWindowMs ?? 10_000;
    this.wsPath = opts.wsPath || "/ws/mcp";
    this.tlsOptions = opts.tlsOptions || null;
    this.onLog = opts.onLog || (() => {});
    this.onConnectorStatus = opts.onConnectorStatus || (() => {});
    this.checkReadiness = opts.checkReadiness || null;
    this.allowedOrigins = opts.allowedOrigins || null;
    this.internalSecret = opts.internalSecret ? String(opts.internalSecret).trim() : "";

    this.httpServer = null;
    this.activeSockets = new Map(); // connKey -> { ws, userId, connectionId, sessionId, lastSeenAt, seenIds, rateCount, rateResetAt }
    this.pendingRequests = new Map(); // rpcId -> { key, resolve, reject, timer }
    this.seenInternalNonces = new Map(); // nonce -> expiresAt
    this.auditLog = [];
    this.heartbeatTimer = null;
  }

  recordAudit(eventType, details) {
    this.auditLog.push({
      eventType,
      timestamp: Date.now(),
      ...details,
    });
    if (this.auditLog.length > 500) {
      this.auditLog.shift();
    }
  }

  isConnected(userId, connectionId) {
    const entry = this.activeSockets.get(connKey(userId, connectionId));
    return Boolean(entry && entry.ws.readyState === 1);
  }

  getHealthSnapshot() {
    return {
      ok: true,
      service: "byo-ai-mcp-relay",
      activeConnections: this.activeSockets.size,
      pendingRequests: this.pendingRequests.size,
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  async listen(port = 0, host = "127.0.0.1") {
    if (this.httpServer) {
      throw new Error("McpRelayServer is already listening.");
    }
    const requestHandler = async (req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      if (urlPath === "/health" || urlPath === "/") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(this.getHealthSnapshot()));
        return;
      }
      if (urlPath === "/ready") {
        if (this.checkReadiness) {
          try {
            await this.checkReadiness();
          } catch (err) {
            res.writeHead(503, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                ok: false,
                service: "byo-ai-mcp-relay",
                error: err instanceof Error ? err.message : "Readiness check failed",
              })
            );
            return;
          }
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(this.getHealthSnapshot()));
        return;
      }
      if (urlPath === "/internal/rpc") {
        await this.handleInternalRpc(req, res);
        return;
      }
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "Not found" }));
    };
    this.httpServer = this.tlsOptions
      ? https.createServer(this.tlsOptions, requestHandler)
      : http.createServer(requestHandler);

    attachWsUpgradeHandler(this.httpServer, {
      path: this.wsPath,
      maxPayloadBytes: this.maxPayloadBytes,
      allowedOrigins: this.allowedOrigins,
      onConnection: (ws) => this.handleSocket(ws),
    });

    await new Promise((resolve, reject) => {
      this.httpServer.once("error", reject);
      this.httpServer.listen(port, host, () => {
        this.httpServer.off("error", reject);
        resolve();
      });
    });

    this.heartbeatTimer = setInterval(() => this.runHeartbeatSweep(), this.heartbeatIntervalMs);
    this.heartbeatTimer.unref?.();

    const addr = this.httpServer.address();
    return {
      host,
      port: typeof addr === "object" && addr ? addr.port : port,
      protocol: this.tlsOptions ? "wss" : "ws",
      path: this.wsPath,
    };
  }

  async close() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const [rpcId, pending] of this.pendingRequests.entries()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("Relay server shutting down."));
      this.pendingRequests.delete(rpcId);
    }
    for (const entry of this.activeSockets.values()) {
      try {
        entry.ws.close(1001, "Relay shutting down");
      } catch {}
    }
    this.activeSockets.clear();
    if (this.httpServer) {
      const srv = this.httpServer;
      this.httpServer = null;
      await new Promise((resolve) => srv.close(() => resolve()));
    }
  }

  runHeartbeatSweep() {
    const now = Date.now();
    for (const [key, entry] of this.activeSockets.entries()) {
      if (now - entry.lastSeenAt > this.idleTimeoutMs) {
        this.recordAudit("relay_idle_timeout", {
          userId: entry.userId,
          connectionId: entry.connectionId,
          sessionId: entry.sessionId,
        });
        entry.ws.close(1001, "Idle timeout");
        this.cleanupSocketEntry(key, entry);
        continue;
      }
      if (entry.ws.readyState === 1) {
        entry.ws.ping();
        this.sendFrame(entry.ws, "ping", entry.sessionId, entry.connectionId, {});
      }
    }
  }

  sendFrame(ws, type, sessionId, connectionId, payload) {
    if (ws.readyState !== 1) return;
    ws.send(
      JSON.stringify({
        messageId: randomUUID(),
        type,
        sessionId: sessionId || "pending",
        connectionId: connectionId || "pending",
        timestamp: Date.now(),
        payload,
      })
    );
  }

  sendErrorAndClose(ws, code, message, closeCode = 1008) {
    this.sendFrame(ws, "error", "pending", "pending", { code, message });
    ws.close(closeCode, message.slice(0, 100));
  }

  cleanupSocketEntry(key, entry) {
    const current = this.activeSockets.get(key);
    if (current !== entry) return;
    this.activeSockets.delete(key);
    for (const [rpcId, pending] of this.pendingRequests.entries()) {
      if (pending.key === key) {
        clearTimeout(pending.timer);
        pending.reject(new Error("Local MCP connector disconnected."));
        this.pendingRequests.delete(rpcId);
      }
    }
    this.onConnectorStatus({
      userId: entry.userId,
      connectionId: entry.connectionId,
      status: "disconnected",
    });
  }

  handleSocket(ws) {
    let authEntry = null;
    const seenIds = new Map();
    let rateCount = 0;
    let rateResetAt = Date.now() + this.rateLimitWindowMs;

    ws.on("pong", () => {
      if (authEntry) authEntry.lastSeenAt = Date.now();
    });

    ws.on("close", () => {
      if (authEntry) {
        this.cleanupSocketEntry(
          connKey(authEntry.userId, authEntry.connectionId),
          authEntry
        );
      }
    });

    ws.on("message", async (raw) => {
      const now = Date.now();
      if (now > rateResetAt) {
        rateCount = 0;
        rateResetAt = now + this.rateLimitWindowMs;
      }
      rateCount += 1;
      if (rateCount > this.rateLimitMaxFrames) {
        this.sendErrorAndClose(ws, "RATE_LIMITED", "Relay frame rate limit exceeded.");
        return;
      }

      if (Buffer.byteLength(raw, "utf8") > this.maxPayloadBytes) {
        this.sendErrorAndClose(ws, "PAYLOAD_TOO_LARGE", "Relay frame exceeds size limit.", 1009);
        return;
      }

      let frame;
      try {
        frame = JSON.parse(raw);
      } catch {
        this.sendErrorAndClose(ws, "INVALID_JSON", "Malformed JSON relay frame.");
        return;
      }

      if (
        !frame ||
        typeof frame !== "object" ||
        Array.isArray(frame) ||
        typeof frame.messageId !== "string" ||
        !frame.messageId.trim() ||
        !VALID_FRAME_TYPES.has(frame.type) ||
        typeof frame.timestamp !== "number" ||
        !Number.isFinite(frame.timestamp)
      ) {
        this.sendErrorAndClose(ws, "INVALID_FRAME", "Invalid relay frame structure.");
        return;
      }

      // Replay protection
      for (const [id, ts] of seenIds.entries()) {
        if (now - ts > this.replayWindowMs) seenIds.delete(id);
      }
      if (Math.abs(now - frame.timestamp) > this.replayWindowMs) {
        this.sendErrorAndClose(ws, "STALE_FRAME", "Relay frame timestamp outside allowed window.");
        return;
      }
      if (seenIds.has(frame.messageId)) {
        this.sendErrorAndClose(ws, "REPLAY_DETECTED", "Duplicate relay messageId rejected.");
        return;
      }
      seenIds.set(frame.messageId, frame.timestamp);

      // Unauthenticated handshake phase
      if (!authEntry) {
        if (frame.type === "pair_hello") {
          const token = String(frame.payload?.pairingToken || "").trim();
          if (!token) {
            this.sendErrorAndClose(ws, "AUTH_FAILED", "Pairing token is required.");
            return;
          }
          const tokenHash = sha256Hex(token);
          const rec = await this.store.getPairingByHash(tokenHash);
          if (!rec) {
            this.recordAudit("relay_pair_rejected", { reason: "unknown_token" });
            this.sendErrorAndClose(ws, "AUTH_FAILED", "Invalid pairing token.");
            return;
          }
          if (now >= rec.expiresAt) {
            this.recordAudit("relay_pair_rejected", {
              userId: rec.userId,
              connectionId: rec.connectionId,
              reason: "expired",
            });
            this.sendErrorAndClose(ws, "TOKEN_EXPIRED", "Pairing token has expired.");
            return;
          }
          if (rec.usedAt !== null) {
            this.recordAudit("relay_pair_rejected", {
              userId: rec.userId,
              connectionId: rec.connectionId,
              reason: "reused",
            });
            this.sendErrorAndClose(ws, "TOKEN_REUSED", "Pairing token already redeemed.");
            return;
          }
          const marked = await this.store.markPairingUsed(tokenHash, now);
          if (!marked) {
            this.sendErrorAndClose(ws, "TOKEN_REUSED", "Pairing token already redeemed.");
            return;
          }

          const sessionSecret = randomBytes(32).toString("base64url");
          const session = {
            sessionId: randomUUID(),
            sessionSecretHash: sha256Hex(sessionSecret),
            userId: rec.userId,
            connectionId: rec.connectionId,
            createdAt: now,
            expiresAt: now + this.sessionTtlMs,
            revokedAt: null,
          };
          await this.store.saveSession(session);

          authEntry = this.bindAuthenticatedSocket(ws, session);
          this.sendFrame(ws, "auth_session", session.sessionId, session.connectionId, {
            sessionId: session.sessionId,
            sessionSecret,
            connectionId: session.connectionId,
            expiresAt: session.expiresAt,
          });
          this.recordAudit("relay_paired", {
            userId: session.userId,
            connectionId: session.connectionId,
            sessionId: session.sessionId,
          });
          return;
        }

        if (frame.type === "auth_session") {
          const sessionId = String(
            frame.payload?.sessionId || frame.sessionId || ""
          ).trim();
          const sessionSecret = String(frame.payload?.sessionSecret || "").trim();
          if (!sessionId || !sessionSecret) {
            this.sendErrorAndClose(ws, "AUTH_FAILED", "Session credentials required.");
            return;
          }
          const session = await this.store.getSession(sessionId);
          if (
            !session ||
            session.revokedAt !== null ||
            now >= session.expiresAt ||
            !timingSafeHexEqual(sha256Hex(sessionSecret), session.sessionSecretHash)
          ) {
            this.recordAudit("relay_session_rejected", { sessionId });
            this.sendErrorAndClose(ws, "SESSION_REVOKED", "Invalid, expired, or revoked session.");
            return;
          }

          authEntry = this.bindAuthenticatedSocket(ws, session);
          this.sendFrame(ws, "auth_session", session.sessionId, session.connectionId, {
            sessionId: session.sessionId,
            connectionId: session.connectionId,
            expiresAt: session.expiresAt,
            reconnected: true,
          });
          this.recordAudit("relay_reconnected", {
            userId: session.userId,
            connectionId: session.connectionId,
            sessionId: session.sessionId,
          });
          return;
        }

        this.sendErrorAndClose(ws, "UNAUTHENTICATED", "Authenticate with pair_hello or auth_session first.");
        return;
      }

      // Authenticated phase
      authEntry.lastSeenAt = now;

      // Verify session is not revoked
      const latestSession = await this.store.getSession(authEntry.sessionId);
      if (
        !latestSession ||
        latestSession.revokedAt !== null ||
        now >= latestSession.expiresAt
      ) {
        this.sendErrorAndClose(ws, "SESSION_REVOKED", "Relay session has been revoked or expired.");
        return;
      }

      if (frame.type === "ping") {
        this.sendFrame(ws, "pong", authEntry.sessionId, authEntry.connectionId, {});
        return;
      }
      if (frame.type === "pong") {
        return;
      }
      if (frame.type === "mcp_response" && frame.payload) {
        const rpcId = String(frame.payload.id ?? "");
        const pending = this.pendingRequests.get(rpcId);
        const expectedKey = connKey(authEntry.userId, authEntry.connectionId);
        if (!pending || pending.key !== expectedKey) {
          return; // Ignore uncorrelated or cross-user response
        }
        clearTimeout(pending.timer);
        this.pendingRequests.delete(rpcId);
        if (frame.payload.error) {
          const errMsg =
            typeof frame.payload.error?.message === "string"
              ? frame.payload.error.message
              : "Local MCP server returned an error.";
          pending.reject(new Error(errMsg));
        } else {
          pending.resolve(frame.payload.result);
        }
        return;
      }
      if (frame.type === "error") {
        this.onLog("warn", `Connector reported error: ${String(frame.payload?.message || "unknown")}`);
      }
    });
  }

  bindAuthenticatedSocket(ws, session) {
    const key = connKey(session.userId, session.connectionId);
    const prev = this.activeSockets.get(key);
    if (prev && prev.ws !== ws) {
      try {
        prev.ws.close(1000, "Replaced by new connector session");
      } catch {}
    }
    const entry = {
      ws,
      userId: session.userId,
      connectionId: session.connectionId,
      sessionId: session.sessionId,
      lastSeenAt: Date.now(),
    };
    this.activeSockets.set(key, entry);
    this.onConnectorStatus({
      userId: session.userId,
      connectionId: session.connectionId,
      status: "connected",
    });
    return entry;
  }

  async handleInternalRpc(req, res) {
    const jsonError = (status, code, message) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, code, error: message }));
    };

    if (req.method !== "POST") {
      return jsonError(405, "METHOD_NOT_ALLOWED", "Only POST is allowed.");
    }
    if (!this.internalSecret) {
      return jsonError(403, "INTERNAL_RPC_DISABLED", "Internal RPC secret is not configured.");
    }

    const tsHeader = String(req.headers["x-byo-relay-ts"] || "").trim();
    const nonce = String(req.headers["x-byo-relay-nonce"] || "").trim();
    const sig = String(req.headers["x-byo-relay-sig"] || "").trim();
    const requestId = String(req.headers["x-byo-relay-req-id"] || randomUUID()).trim();

    if (!tsHeader || !nonce || !sig || nonce.length > 128) {
      return jsonError(401, "UNAUTHORIZED", "Missing internal RPC authentication headers.");
    }

    const ts = Number(tsHeader);
    const now = Date.now();
    if (!Number.isFinite(ts) || Math.abs(now - ts) > 30_000) {
      return jsonError(401, "TIMESTAMP_EXPIRED", "Internal RPC timestamp is expired or invalid.");
    }

    const declaredLength = Number(req.headers["content-length"]);
    if (Number.isFinite(declaredLength) && declaredLength > this.maxPayloadBytes) {
      return jsonError(413, "PAYLOAD_TOO_LARGE", "Internal RPC payload exceeds limit.");
    }

    let rawBody = "";
    try {
      rawBody = await new Promise((resolve, reject) => {
        let bytes = 0;
        const chunks = [];
        req.on("data", (chunk) => {
          bytes += chunk.length;
          if (bytes > this.maxPayloadBytes) {
            reject(new Error("PAYLOAD_TOO_LARGE"));
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        req.on("error", reject);
      });
    } catch (err) {
      if (err instanceof Error && err.message === "PAYLOAD_TOO_LARGE") {
        return jsonError(413, "PAYLOAD_TOO_LARGE", "Internal RPC payload exceeds limit.");
      }
      return jsonError(400, "READ_ERROR", "Failed to read request body.");
    }

    const expectedSig = createHmac("sha256", this.internalSecret)
      .update(`${tsHeader}.${nonce}.POST.${rawBody}`)
      .digest("hex");
    if (!timingSafeHexEqual(sig, expectedSig)) {
      return jsonError(401, "INVALID_SIGNATURE", "Invalid internal RPC signature.");
    }

    // Prune expired nonces and reject replays (use atomic shared store when available)
    if (typeof this.store.claimInternalNonce === "function") {
      let claimed = false;
      try {
        claimed = await this.store.claimInternalNonce(nonce, 60_000);
      } catch {
        return jsonError(503, "STORE_UNAVAILABLE", "Shared nonce store unavailable.");
      }
      if (!claimed) {
        return jsonError(409, "REPLAY_DETECTED", "Replayed internal RPC nonce rejected.");
      }
    } else {
      for (const [k, exp] of this.seenInternalNonces.entries()) {
        if (now >= exp) this.seenInternalNonces.delete(k);
      }
      if (this.seenInternalNonces.has(nonce)) {
        return jsonError(409, "REPLAY_DETECTED", "Replayed internal RPC nonce rejected.");
      }
      this.seenInternalNonces.set(nonce, now + 60_000);
    }

    let body;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return jsonError(400, "INVALID_JSON", "Request body must be valid JSON.");
    }

    const action = typeof body?.action === "string" ? body.action.trim() : "";
    const userId = typeof body?.userId === "string" ? body.userId.trim() : "";
    const connectionId = typeof body?.connectionId === "string" ? body.connectionId.trim() : "";
    if (!userId || !connectionId || !["rpc", "status", "disconnect"].includes(action)) {
      return jsonError(400, "INVALID_REQUEST", "Valid action, userId, and connectionId are required.");
    }

    if (action === "status") {
      const entry = this.activeSockets.get(connKey(userId, connectionId));
      if (!entry || entry.ws.readyState !== 1) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, requestId, connected: false }));
        return;
      }
      try {
        const session = await this.store.getSession(entry.sessionId);
        const valid = Boolean(session && !session.revokedAt && Date.now() < session.expiresAt);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, requestId, connected: valid }));
      } catch {
        return jsonError(503, "STORE_UNAVAILABLE", "Shared session store unavailable.");
      }
      return;
    }

    if (action === "disconnect") {
      await this.disconnectConnection(userId, connectionId);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, requestId, disconnected: true }));
      return;
    }

    const method = typeof body?.method === "string" ? body.method.trim() : "";
    if (!ALLOWED_MCP_METHODS.has(method)) {
      return jsonError(403, "METHOD_NOT_ALLOWED", `MCP method "${method}" is not allowed.`);
    }

    const entry = this.activeSockets.get(connKey(userId, connectionId));
    if (!entry || entry.ws.readyState !== 1) {
      return jsonError(404, "CONNECTOR_OFFLINE", "Local MCP connector is not connected.");
    }
    if (entry.userId !== userId || entry.connectionId !== connectionId) {
      return jsonError(403, "FORBIDDEN", "Cross-user or cross-connection RPC denied.");
    }

    // Verify shared session state (fail closed if store is unreachable)
    let session;
    try {
      session = await this.store.getSession(entry.sessionId);
    } catch {
      return jsonError(503, "STORE_UNAVAILABLE", "Shared session store unavailable.");
    }
    if (!session || session.revokedAt || Date.now() >= session.expiresAt) {
      await this.disconnectConnection(userId, connectionId);
      return jsonError(401, "SESSION_EXPIRED", "Relay session is expired or revoked.");
    }

    const params = body?.params && typeof body.params === "object" && !Array.isArray(body.params)
      ? body.params
      : {};
    const rawTimeout = typeof body?.timeoutMs === "number" ? body.timeoutMs : 15_000;
    const timeoutMs = Math.min(Math.max(rawTimeout, 1_000), 60_000);

    try {
      const result = await this.sendMcpRequest(userId, connectionId, method, params, timeoutMs);
      this.recordAudit("internal_rpc_executed", { requestId, userId, connectionId, method });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, requestId, result }));
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : "MCP relay RPC failed.";
      const msg = this.internalSecret
        ? rawMsg.split(this.internalSecret).join("[REDACTED]")
        : rawMsg;
      const isTimeout = /timed out/i.test(msg);
      return jsonError(isTimeout ? 504 : 502, isTimeout ? "MCP_TIMEOUT" : "MCP_RPC_ERROR", msg);
    }
  }

  async sendMcpRequest(userId, connectionId, method, params = {}, timeoutMs = 15_000) {
    if (!ALLOWED_MCP_METHODS.has(method)) {
      throw new Error(`MCP method "${method}" is not allowed on relay.`);
    }
    const key = connKey(userId, connectionId);
    const entry = this.activeSockets.get(key);
    if (!entry || entry.ws.readyState !== 1) {
      throw new Error("Local MCP connector is not connected.");
    }

    const rpcId = randomUUID();
    if (this.pendingRequests.has(rpcId)) {
      throw new Error("Duplicate RPC correlation ID.");
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(rpcId);
        reject(new Error(`MCP relay request "${method}" timed out after ${timeoutMs}ms.`));
      }, timeoutMs);

      this.pendingRequests.set(rpcId, { key, resolve, reject, timer });

      try {
        this.sendFrame(entry.ws, "mcp_request", entry.sessionId, entry.connectionId, {
          jsonrpc: "2.0",
          id: rpcId,
          method,
          params,
        });
      } catch (err) {
        clearTimeout(timer);
        this.pendingRequests.delete(rpcId);
        reject(err instanceof Error ? err : new Error("Failed to send relay request."));
      }
    });
  }

  async disconnectConnection(userId, connectionId) {
    const key = connKey(userId, connectionId);
    const entry = this.activeSockets.get(key);
    if (entry) {
      entry.ws.close(1000, "Connection revoked by user");
      this.cleanupSocketEntry(key, entry);
    }
  }
}
