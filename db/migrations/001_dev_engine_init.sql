-- Phase 1: DEV AI Development Engine — Initial Neon PostgreSQL Schema
-- Strictly isolated from the existing Conversation Engine (Redis/Gemini pool).
-- Run ONLY via Neon direct connection string during approved migrations.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Encrypted BYOK Provider Credentials (AES-256-GCM envelope)
CREATE TABLE IF NOT EXISTS user_provider_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'gemini', 'anthropic', 'deepseek')),
  label TEXT NOT NULL DEFAULT 'Default key',
  encrypted_key TEXT NOT NULL,
  iv TEXT NOT NULL,
  auth_tag TEXT NOT NULL,
  key_version INTEGER NOT NULL DEFAULT 1 CHECK (key_version >= 1),
  key_hint TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_user_provider_keys_user_provider
  ON user_provider_keys (user_id, provider);

-- 2. Per-User MCP Server Registry (Remote HTTPS + Outbound WSS Local Connector)
CREATE TABLE IF NOT EXISTS user_mcp_servers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  transport TEXT NOT NULL CHECK (transport IN ('https_remote', 'local_wss')),
  endpoint_url TEXT,
  encrypted_auth TEXT,
  auth_iv TEXT,
  auth_tag TEXT,
  key_version INTEGER NOT NULL DEFAULT 1,
  allowed_tools JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'disconnected'
    CHECK (status IN ('connected', 'disconnected', 'error')),
  last_health_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_mcp_servers_user
  ON user_mcp_servers (user_id, status);

-- 3. Per-User Isolated Development Workspaces (snapshots stored in GCS)
CREATE TABLE IF NOT EXISTS dev_workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN ('web', 'android', 'games', '2d_3d', 'backend', 'automation')
  ),
  gcs_prefix TEXT NOT NULL,
  storage_bytes BIGINT NOT NULL DEFAULT 0 CHECK (storage_bytes >= 0),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'archived', 'deleted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dev_workspaces_user_active
  ON dev_workspaces (user_id, status, last_active_at DESC);

-- 4. Development Tasks & Checkpointed Execution State
CREATE TABLE IF NOT EXISTS dev_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  workspace_id UUID NOT NULL REFERENCES dev_workspaces(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'gemini', 'anthropic', 'deepseek')),
  model TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED', 'FAILED', 'CANCELLED')),
  overall_percent INTEGER NOT NULL DEFAULT 0 CHECK (overall_percent BETWEEN 0 AND 100),
  steps_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  pending_approval_json JSONB,
  transcript_gcs_uri TEXT,
  attempt_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dev_tasks_user_updated
  ON dev_tasks (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_dev_tasks_workspace
  ON dev_tasks (workspace_id, created_at DESC);

-- 5. Redacted Task Execution Logs
CREATE TABLE IF NOT EXISTS dev_task_logs (
  id BIGSERIAL PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES dev_tasks(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error', 'tool')),
  redacted_message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dev_task_logs_task
  ON dev_task_logs (task_id, id ASC);

-- 6. Immutable Security Audit Events
CREATE TABLE IF NOT EXISTS audit_events (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  redacted_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_events_user_time
  ON audit_events (user_id, created_at DESC);
