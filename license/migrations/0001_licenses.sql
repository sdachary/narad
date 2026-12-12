-- narad-license schema (D1)
-- Keys are stored as sha256 hashes: a database dump cannot be turned back into
-- working licence keys. last_seen is epoch milliseconds.
-- period_end is the end of the paid period in epoch seconds; NULL means a
-- perpetual licence. provider and provider_event_id record which payment
-- provider paid, and which of its events did — the event id is the idempotency
-- key, so a replayed webhook is a no-op instead of a second licence.
-- This file mirrors the schema in functions/_lib/license.js; a database that
-- already has the table is upgraded by the ALTER in addMissingColumns().

CREATE TABLE IF NOT EXISTS licenses (
  key_hash       TEXT PRIMARY KEY,
  tier           TEXT NOT NULL CHECK (tier IN ('starter', 'pro', 'enterprise')),
  customer_email TEXT NOT NULL,
  install_id     TEXT,
  issued_at      INTEGER NOT NULL,
  last_seen      INTEGER NOT NULL,
  revoked        INTEGER NOT NULL DEFAULT 0,
  period_end     INTEGER,
  provider       TEXT,
  provider_event_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_licenses_email ON licenses (customer_email);
CREATE INDEX IF NOT EXISTS idx_licenses_last_seen ON licenses (last_seen);
