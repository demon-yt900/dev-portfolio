-- Rollback for 002_api_tokens_init.sql
DROP TABLE IF EXISTS byo_api_token_logs;
DROP TABLE IF EXISTS byo_api_tokens;
