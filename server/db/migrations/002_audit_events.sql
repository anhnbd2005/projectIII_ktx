-- Migration 002 is additive and keeps all previously entered data.
CREATE TABLE IF NOT EXISTS audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_code TEXT NOT NULL,
  metadata TEXT,
  occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_events(entity_type, entity_code, occurred_at);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_events(occurred_at);
