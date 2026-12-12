-- Purchase orders (KAN-277): one row per paid order, so a redelivered
-- webhook is a no-op instead of a second repo and a second email.
-- The statements are mirrored in functions/_lib/provisioner.js, which cannot
-- read files at runtime; license/tests/purchase.test.js asserts the two match.
CREATE TABLE IF NOT EXISTS purchase_orders (
  order_id         TEXT PRIMARY KEY,
  tier             TEXT NOT NULL CHECK (tier IN ('starter', 'pro', 'enterprise')),
  customer_email   TEXT NOT NULL,
  customer_name    TEXT,
  repo             TEXT,
  licence_key_hash TEXT,
  email_sent_at    INTEGER,
  status           TEXT NOT NULL DEFAULT 'pending',
  created_at       INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_purchase_orders_email ON purchase_orders (customer_email);
