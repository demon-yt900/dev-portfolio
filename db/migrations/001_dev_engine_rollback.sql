-- Phase 1 Rollback: DEV AI Development Engine Initial Schema
-- Drops tables in reverse foreign-key dependency order.
-- Safe to run if rolling back Phase 1 before any production data exists.
-- Does NOT affect the existing Conversation Engine (which uses Upstash Redis & localStorage).

DROP TABLE IF EXISTS audit_events;
DROP TABLE IF EXISTS dev_task_logs;
DROP TABLE IF EXISTS dev_tasks;
DROP TABLE IF EXISTS dev_workspaces;
DROP TABLE IF EXISTS user_mcp_servers;
DROP TABLE IF EXISTS user_provider_keys;
