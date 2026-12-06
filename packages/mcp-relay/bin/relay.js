#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { McpRelayServer } from "../src/relay-server.mjs";

function parseArgs(argv) {
  const opts = {
    port: Number(process.env.MCP_RELAY_PORT || process.env.PORT || 8787),
    host: process.env.MCP_RELAY_HOST || "127.0.0.1",
    storeDir:
      process.env.MCP_STORE_DIR ||
      path.join(os.homedir(), ".byo-ai-dev-workspaces", "_mcp-store"),
    tlsCert: process.env.MCP_RELAY_TLS_CERT || "",
    tlsKey: process.env.MCP_RELAY_TLS_KEY || "",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--port" && argv[i + 1]) opts.port = Number(argv[++i]);
    else if (a === "--host" && argv[i + 1]) opts.host = argv[++i];
    else if (a === "--store-dir" && argv[i + 1]) opts.storeDir = argv[++i];
    else if (a === "--tls-cert" && argv[i + 1]) opts.tlsCert = argv[++i];
    else if (a === "--tls-key" && argv[i + 1]) opts.tlsKey = argv[++i];
  }
  return opts;
}

// Lightweight filesystem pairing/session reader compatible with FileSystemMcpStore
function createFsRelayStore(rootDir) {
  const readJson = async (filePath) => {
    try {
      return JSON.parse(await fs.promises.readFile(filePath, "utf8"));
    } catch {
      return null;
    }
  };
  const writeJson = async (filePath, data) => {
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
    const tmp = `${filePath}.tmp.${process.pid}`;
    await fs.promises.writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    await fs.promises.rename(tmp, filePath);
  };
  return {
    getPairingByHash: (h) => readJson(path.join(rootDir, "pairings", `${h}.json`)),
    markPairingUsed: async (h, usedAt) => {
      const p = path.join(rootDir, "pairings", `${h}.json`);
      const rec = await readJson(p);
      if (!rec || rec.usedAt !== null) return false;
      rec.usedAt = usedAt;
      await writeJson(p, rec);
      return true;
    },
    saveSession: (s) => writeJson(path.join(rootDir, "sessions", `${s.sessionId}.json`), s),
    getSession: (id) => readJson(path.join(rootDir, "sessions", `${id}.json`)),
    revokeSession: async (id, revokedAt) => {
      const p = path.join(rootDir, "sessions", `${id}.json`);
      const s = await readJson(p);
      if (s) {
        s.revokedAt = revokedAt;
        await writeJson(p, s);
      }
    },
  };
}

// Upstash/Vercel KV REST store compatible with SharedMcpStateStore (`byo_mcp:*`)
function resolveRelayRedis() {
  const pairs = [
    ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"],
    ["KV_REST_API_URL", "KV_REST_API_TOKEN"],
    ["REDIS_REST_URL", "REDIS_REST_TOKEN"],
  ];
  for (const [u, t] of pairs) {
    const url = process.env[u]?.trim();
    const token = process.env[t]?.trim();
    if (url && token) return { url: url.replace(/\/$/, ""), token };
  }
  return null;
}

function createRedisRelayStore(creds, prefix = "byo_mcp") {
  const cmd = async (args) => {
    const res = await fetch(creds.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${creds.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Redis error HTTP ${res.status}`);
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    return data.result;
  };
  return {
    ping: async () => {
      const pong = await cmd(["PING"]);
      if (String(pong).toUpperCase() !== "PONG") {
        throw new Error("Unexpected Redis PING response.");
      }
      return true;
    },
    getPairingByHash: async (h) => {
      const raw = await cmd(["GET", `${prefix}:pairing:${h}`]);
      return raw ? JSON.parse(raw) : null;
    },
    markPairingUsed: async (h, usedAt) => {
      const claimed = await cmd([
        "SET",
        `${prefix}:pairing_used:${h}`,
        String(usedAt),
        "PX",
        1800000,
        "NX",
      ]);
      if (claimed !== "OK") return false;
      const raw = await cmd(["GET", `${prefix}:pairing:${h}`]);
      if (!raw) return false;
      const rec = JSON.parse(raw);
      if (rec.usedAt !== null) return false;
      rec.usedAt = usedAt;
      await cmd(["SET", `${prefix}:pairing:${h}`, JSON.stringify(rec), "PX", 1800000]);
      return true;
    },
    saveSession: async (s) => {
      const ttl = Math.max(s.expiresAt - Date.now(), 60000);
      await cmd(["SET", `${prefix}:session:${s.sessionId}`, JSON.stringify(s), "PX", Math.ceil(ttl)]);
    },
    getSession: async (id) => {
      const raw = await cmd(["GET", `${prefix}:session:${id}`]);
      return raw ? JSON.parse(raw) : null;
    },
    revokeSession: async (id, revokedAt) => {
      const raw = await cmd(["GET", `${prefix}:session:${id}`]);
      if (!raw) return;
      const s = JSON.parse(raw);
      s.revokedAt = revokedAt;
      const ttl = Math.max(s.expiresAt - Date.now(), 60000);
      await cmd(["SET", `${prefix}:session:${id}`, JSON.stringify(s), "PX", Math.ceil(ttl)]);
    },
    claimInternalNonce: async (nonce, ttlMs = 60000) => {
      const res = await cmd([
        "SET",
        `${prefix}:internal_nonce:${nonce}`,
        "1",
        "PX",
        Math.ceil(ttlMs),
        "NX",
      ]);
      return res === "OK";
    },
  };
}

function redactRelayLog(msg, extraSecrets = []) {
  let out = String(msg || "");
  for (const s of extraSecrets) {
    if (s && s.length >= 4) out = out.split(s).join("[REDACTED]");
  }
  return out
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/\b(sk|byo|mcp_pair|mcp_sess)_[A-Za-z0-9_-]{6,}/g, "[REDACTED_TOKEN]");
}

const opts = parseArgs(process.argv.slice(2));
const tlsOptions =
  opts.tlsCert && opts.tlsKey
    ? {
        cert: fs.readFileSync(opts.tlsCert),
        key: fs.readFileSync(opts.tlsKey),
      }
    : null;

const redisCreds = resolveRelayRedis();
if (
  !redisCreds &&
  process.env.NODE_ENV === "production" &&
  process.env.MCP_RELAY_ALLOW_LOCAL_FS_STORE !== "true"
) {
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: "error",
      service: "byo-ai-mcp-relay",
      msg: "UPSTASH_REDIS_REST_URL / KV_REST_API_URL is required in production. Refusing insecure local filesystem fallback.",
    })
  );
  process.exit(1);
}

const redisStore = redisCreds ? createRedisRelayStore(redisCreds) : null;
const allowedOrigins = (process.env.MCP_RELAY_ALLOWED_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const internalSecret = (process.env.MCP_RELAY_INTERNAL_SECRET || "").trim();
if (process.env.NODE_ENV === "production" && !internalSecret) {
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: "error",
      service: "byo-ai-mcp-relay",
      msg: "MCP_RELAY_INTERNAL_SECRET is required in production.",
    })
  );
  process.exit(1);
}

const relay = new McpRelayServer({
  store: redisStore || createFsRelayStore(opts.storeDir),
  tlsOptions,
  allowedOrigins,
  internalSecret,
  checkReadiness: redisStore ? () => redisStore.ping() : null,
  onLog: (level, msg) => {
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      service: "byo-ai-mcp-relay",
      msg: redactRelayLog(msg, [
        ...(redisCreds ? [redisCreds.token] : []),
        ...(internalSecret ? [internalSecret] : []),
      ]),
    });
    console[level === "error" ? "error" : "log"](line);
  },
});

const info = await relay.listen(opts.port, opts.host);
console.log(
  `[byo-ai-relay] Listening on ${info.protocol}://${info.host}:${info.port}${info.path}`
);

const shutdown = async () => {
  await relay.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
