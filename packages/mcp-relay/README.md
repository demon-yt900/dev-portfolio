# BYO AI MCP Relay (`@byo-ai/mcp-relay`)

Standalone authenticated WebSocket (`WSS`) relay server bridging local STDIO MCP connectors to the BYO AI Development Gateway.

## Environment Variables (Relay Service)

- `MCP_RELAY_HOST` (default `127.0.0.1`; set `0.0.0.0` in containers)
- `MCP_RELAY_PORT` (default `8787`; falls back to `PORT` when injected by PaaS)
- `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_*` / `REDIS_REST_*`) — **required in production** so pairing tokens, sessions, and internal RPC nonces are shared with Next.js.
- `MCP_RELAY_INTERNAL_SECRET` — **required in production** (32+ random bytes); shared HMAC-SHA256 secret for `POST /internal/rpc` from Next.js.
- `MCP_RELAY_ALLOWED_ORIGINS` — optional comma-separated allowed `Origin` headers for browser WebSocket checks.
- `MCP_RELAY_TLS_CERT` & `MCP_RELAY_TLS_KEY` — optional when TLS is terminated at the reverse proxy / PaaS load balancer (Render, Fly.io, Railway).
- `MCP_RELAY_ALLOW_LOCAL_FS_STORE` — set `true` only for single-instance local dev; production refuses local disk fallback without Redis.

## Environment Variables (Next.js / Vercel)

- `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` (same Redis database as the relay)
- `MCP_RELAY_PUBLIC_URL=wss://<your-relay-host>/ws/mcp` (`wss://` enforced in production)
- `MCP_RELAY_INTERNAL_SECRET` (exact same secret configured on the relay)
- `DEV_ENGINE_ENABLED=true` (only when ready to activate)

## Hosting & Deployment

- Persistent Node.js `>=22.0.0` container using `packages/mcp-relay/Dockerfile`.
- Start command: `node bin/relay.js`
- Liveness: `GET /health` (`200 OK`)
- Readiness: `GET /ready` (`200 OK`, or `503` if Upstash Redis ping fails)
- Blueprints provided:
  - `packages/mcp-relay/render.yaml` (Render Free Docker Web Service, Singapore)
  - `packages/mcp-relay/fly.toml` (Fly.io Singapore `sin`, always-on)

## Rollback

- **Render:** Dashboard -> Service -> Events -> select previous healthy deploy -> **Rollback to this deploy**.
- **Fly.io:** Run `fly releases` to list image tags, then `fly deploy --image <previous-image-ref>`.
- **Emergency Kill Switch:** Set `DEV_ENGINE_ENABLED=false` on Next.js to immediately disable all MCP relay traffic.
