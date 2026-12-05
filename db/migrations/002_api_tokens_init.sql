-- Phase P0: BYO AI API Token & Developer Platform — Neon PostgreSQL Schema
-- Compatible with 001_dev_engine_init.sql (keyed by user_id, uses pgcrypto).
-- Run ONLY via Neon direct connection string during approved migrations.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Per-User Hashed API Tokens (plaintext is NEVER stored)
CREATE TABLE IF NOT EXISTS byo_api_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  token_hint TEXT NOT NULL,
  scopes JSONB NOT NULL DEFAULT '[]'::jsonb,
  rate_limit_per_min INTEGER NOT NULL DEFAULT 60 CHECK (rate_limit_per_min BETWEEN 1 AND 300),
  request_count BIGINT NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_byo_api_tokens_user
  ON byo_api_tokens (user_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_byo_api_tokens_hash
  ON byo_api_tokens (token_hash);

-- 2. API Token Request & Usage Logs (redacted; no plaintext tokens)
CREATE TABLE IF NOT EXISTS byo_api_token_logs (
  id BIGSERIAL PRIMARY KEY,
  token_id UUID NOT NULL REFERENCES byo_api_tokens(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  scope_used TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_byo_api_token_logs_user_time
  ON byo_api_token_logs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_byo_api_token_logs_token_time
  ON byo_api_token_logs (token_id, created_at DESC);

-- 3. Immutable Audit Events reuse `audit_events` from 001_dev_engine_init.sql
-- (event_type in: 'token_created', 'token_revoked', 'token_regenerated', 'token_scope_denied', 'token_rate_limited')
