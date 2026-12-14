-- Recommended indexes for coin-manager PostgreSQL schema (non-invasive DDL)
CREATE INDEX IF NOT EXISTS idx_session_token ON "Session" (token);
CREATE INDEX IF NOT EXISTS idx_session_user_id ON "Session" ("userId");
CREATE INDEX IF NOT EXISTS idx_transaction_user_id ON "Transaction" ("userId");
CREATE INDEX IF NOT EXISTS idx_debt_user_paid ON "Debt" ("userId", paid);
CREATE INDEX IF NOT EXISTS idx_credit_user_paid ON "Credit" ("userId", paid);
CREATE INDEX IF NOT EXISTS idx_user_token ON "User" (token) WHERE token IS NOT NULL;
ANALYZE;
