# BYO AI Development Engine — Phase 1 Schema & KMS Evaluation

## 1. Strict Separation from Conversation Engine
- **Conversation Engine (`/api/ai`, `/api/ai/status`):** Uses Upstash Redis (`lib/quota.ts`, `lib/idempotency.ts`), the 20-key Gemini pool (`lib/gemini-pool.ts`), and browser `localStorage` (`dev-portfolio-ai-sessions`). It has **zero** dependency on Neon PostgreSQL.
- **Development Engine (`db/migrations/001_dev_engine_init.sql`):** Isolated tables keyed by `user_id` (`authUser.sub` from `lib/auth.ts`).

## 2. Entity Relationships
- `user_provider_keys (1) -> user_id`: Stores AES-256-GCM encrypted BYOK keys (`openai`, `gemini`, `anthropic`, `deepseek`) with `iv`, `auth_tag`, `key_version`, and masked `key_hint`.
- `user_mcp_servers (1) -> user_id`: Stores remote HTTPS or local outbound-WSS MCP server configs and optional encrypted auth headers.
- `dev_workspaces (1) -> user_id`: Stores GCS workspace prefix (`gs://<bucket>/<userId>/<workspaceId>/`) and byte accounting.
- `dev_tasks (*) -> dev_workspaces (1)` (`ON DELETE CASCADE`): Stores task status, `overall_percent`, `steps_json`, `pending_approval_json`, and `attempt_id` for Cloud Tasks recovery.
- `dev_task_logs (*) -> dev_tasks (1)` (`ON DELETE CASCADE`): Stores redacted execution logs.
- `audit_events`: Immutable security audit trail for key CRUD, MCP changes, approvals, and destructive commands.

## 3. Neon PostgreSQL Compatibility & Migration Strategy
- Runtime queries from Vercel Control Plane & Cloud Run workers MUST use Neon's **PgBouncer pooled URL** (`-pooler` hostname, `sslmode=require`).
- DDL migrations (`001_dev_engine_init.sql` / `001_dev_engine_rollback.sql`) MUST run against Neon's **direct (non-pooled) URL** after taking a pre-migration Neon branch or `pg_dump` snapshot.

## 4. Master Key Management: Env Key vs. Google Cloud KMS Evaluation
| Criterion | `VAULT_MASTER_KEY_V1/V2` (Env / Secret Manager) | Google Cloud KMS (Recommended for Production) |
| :--- | :--- | :--- |
| **How it works** | 32-byte AES-256 key loaded into server memory from env / GCP Secret Manager. | Envelope encryption: KMS holds non-exportable KEK; app generates per-record DEK, encrypts data with DEK (AES-256-GCM), and wraps DEK via Cloud KMS `Encrypt`/`Decrypt` API. |
| **Blast radius if app env leaks** | All keys encrypted under that version can be decrypted offline. | Attacker cannot extract KEK from KMS; every decrypt call is IAM-audited in Cloud Audit Logs. |
| **Latency & Cost** | `0ms` network overhead, `$0` KMS API cost. | ~5–15ms per KMS call (mitigated by short-lived in-memory DEK cache), ~$0.06/active key version/mo + $0.03/10k ops. |
| **Phase 2 Choice** | Implemented in `lib/dev-engine/vault.ts` with `key_version` + AAD (`userId:provider:keyId`) for local & CI testing without cloud accounts. | Phase 8 upgrade path: plug a `KmsKeyProvider` into `vault.ts` without changing DB schema (`key_version` already supports KMS key version IDs). |
