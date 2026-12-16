-- Realistic production-scale seed for Stage 2+ database & performance engineering
-- Keeps existing seeded users (user@test.com, user1@example.com, user2@example.com) untouched
-- and adds realistic multi-tenant volume so missing indexes & Seq Scans manifest accurately.

BEGIN;

-- 1. Add 1,000 additional users (reusing existing bcrypt hash from user@test.com for speed)
INSERT INTO "User" (email, password, amount, "createdAt")
SELECT
  'scale_user_' || g || '@perf.local',
  (SELECT password FROM "User" WHERE email = 'user@test.com' LIMIT 1),
  (random() * 50000)::double precision,
  now() - (random() * interval '365 days')
FROM generate_series(1, 1000) AS g
ON CONFLICT (email) DO NOTHING;

-- 2. Add 50,000 historical Session rows (simulating unbounded session accumulation - no logout/TTL)
INSERT INTO "Session" ("userId", token, "createdAt")
SELECT
  ((g % 1000) + 4),
  'hist_jwt_token_' || md5(g::text || '_salt') || '.' || md5((g * 7)::text),
  now() - (random() * interval '180 days')
FROM generate_series(1, 50000) AS g;

-- 3. Add 100,000 Transaction rows across users (plus 500 for user@test.com)
INSERT INTO "Transaction" ("userId", entity, description, amount, "createdAt")
SELECT
  ((g % 1000) + 4),
  'Merchant ' || (g % 200),
  'Historical transaction #' || g,
  CASE WHEN g % 3 = 0 THEN (random() * 2000)::double precision ELSE -1 * (random() * 500)::double precision END,
  now() - (random() * interval '365 days')
FROM generate_series(1, 100000) AS g;

INSERT INTO "Transaction" ("userId", entity, description, amount, "createdAt")
SELECT
  (SELECT id FROM "User" WHERE email = 'user@test.com' LIMIT 1),
  'Store ' || (g % 50),
  'Scale history item #' || g,
  -1 * ((g % 250) + 5)::double precision,
  now() - (g * interval '1 hour')
FROM generate_series(1, 500) AS g;

-- 4. Add 40,000 Debt rows across users (50% paid, 50% unpaid)
INSERT INTO "Debt" ("userId", description, creditor, amount, paid, "payDate", "createdAt")
SELECT
  ((g % 1000) + 4),
  'Debt #' || g,
  'Creditor ' || (g % 100),
  ((g % 5000) + 50)::double precision,
  (g % 2 = 0),
  CASE WHEN g % 2 = 0 THEN now() - (random() * interval '90 days') ELSE now() + (random() * interval '90 days') END,
  now() - (random() * interval '365 days')
FROM generate_series(1, 40000) AS g;

-- 5. Add 40,000 Credit rows across users (50% paid, 50% unpaid)
INSERT INTO "Credit" ("userId", description, debtor, amount, paid, "payDate", "createdAt")
SELECT
  ((g % 1000) + 4),
  'Credit #' || g,
  'Debtor ' || (g % 100),
  ((g % 3000) + 25)::double precision,
  (g % 2 = 0),
  CASE WHEN g % 2 = 0 THEN now() - (random() * interval '90 days') ELSE now() + (random() * interval '90 days') END,
  now() - (random() * interval '365 days')
FROM generate_series(1, 40000) AS g;

COMMIT;

VACUUM ANALYZE;
