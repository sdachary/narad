-- narad-license schema (D1)
-- Keys are stored as sha256 hashes: a database dump cannot be turned back into
-- working licence keys. last_seen is epoch milliseconds.

CREATE TABLE IF NOT EXISTS licenses (
  key_hash       TEXT PRIMARY KEY,
  tier           TEXT NOT NULL CHECK (tier IN ('starter', 'pro', 'enterprise')),
  customer_email TEXT NOT NULL,
  install_id     TEXT,
  issued_at      INTEGER NOT NULL,
  last_seen      INTEGER NOT NULL,
  revoked        INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_licenses_email ON licenses (customer_email);
CREATE INDEX IF NOT EXISTS idx_licenses_last_seen ON licenses (last_seen);
