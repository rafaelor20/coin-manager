# Etapa 2 — Engenharia de Banco de Dados (PostgreSQL e Prisma)

> **Regra respeitada:** Nenhuma linha de código ou `schema.prisma` do projeto foi modificada. Os experimentos de índices (DDL direto no banco isolado `perf_postgres`) e de pool de conexões (via `DATABASE_URL` no ambiente isolado) validam empiricamente os ganhos no PostgreSQL 17.

## 1. Diagnóstico Estrutural do Schema e das Consultas Prisma

O banco foi populado com um volume realista de produção (`seed-scale.sql`) mantendo os usuários originais:
- **1.003** `User` | **50.008** `Session` (crescimento ilimitado pois não há logout/TTL) | **100.577** `Transaction` (525 para `user@test.com`) | **40.072** `Debt` | **40.076** `Credit`.

### Problemas Encontrados no Código/Schema Atual
1. **Zero índices secundários** em `back-end/prisma/schema.prisma`: existem apenas chaves primárias (`@id`) e `User.email @unique`. Todas as FKs (`Session.token`, `Session.userId`, `Transaction.userId`, `Debt.userId`, `Credit.userId`, `User.token`) executam **Sequential Scan** completo.
2. **Consultas duplicadas e padrão N+1 / redundante:**
   - `back-end/src/routers/transaction-router.ts`: `authenticateToken` é aplicado **2×** em `POST /transactions/store` e `DELETE /transactions/delete/:id` -> 2× `SELECT FROM "Session"` por requisição.
   - `back-end/src/services/debt-service/index.ts`: `getDebtById` e `debtPayment` chamam `checkUserIdByDebtId` (`SELECT Debt`) e em seguida `debtRepository.getDebtById` (`SELECT Debt`) **novamente** para o mesmo ID.
   - `back-end/src/services/credit-service/index.ts`: `getCreditById` e `creditPayment` fazem o mesmo padrão duplicado (**2× `SELECT Credit`**).
   - `storeTransaction`, `deleteTransaction`, `storeDebt` e `storeCredit` chamam `checkUserById(userId)` **sem `await`**, gerando consultas concorrentes soltas ("fire-and-forget") que consomem conexões do pool fora do ciclo da requisição e causam *unhandled promise rejections* se falharem.
3. **Ausência de transações atômicas (`prisma.$transaction`)** em `debtPayment` e `creditPayment` (6 queries isoladas sem atomicidade).

---

## 2. Experimento A/B: Consultas Sem vs Com Índices (`EXPLAIN (ANALYZE, BUFFERS)`)

Índices aplicados via DDL não-invasivo (`create-indexes.sql`):
```sql
CREATE INDEX idx_session_token ON "Session" (token);
CREATE INDEX idx_session_user_id ON "Session" ("userId");
CREATE INDEX idx_transaction_user_id ON "Transaction" ("userId");
CREATE INDEX idx_debt_user_paid ON "Debt" ("userId", paid);
CREATE INDEX idx_credit_user_paid ON "Credit" ("userId", paid);
CREATE INDEX idx_user_token ON "User" (token) WHERE token IS NOT NULL;
```

![Impacto de Índices e Pool](./charts/stage2_indexes_and_pool.svg)

### 2.1 Comparativo `EXPLAIN (ANALYZE, BUFFERS)`

| Consulta | Plano SEM Índice | Buffers / Tempo SEM | Plano COM Índice | Buffers / Tempo COM | Ganho |
|---|---|---:|---|---:|---:|
| **Q1: `Session` por `token`** (`authenticateToken`) | `Seq Scan` | 820 blks / **4,016 ms** | `Index Scan (idx_session_token)` | 4 blks / **0,097 ms** | **41,4×** (`-99,5%` buffers) |
| **Q2: `Transaction` por `userId`** (`/historic`) | `Seq Scan` | 1.241 blks / **6,679 ms** | `Bitmap Index Scan (idx_transaction_user_id)` | 9 blks / **0,240 ms** | **27,8×** (`-99,3%` buffers) |
| **Q3: `Debt` (`userId, paid=false`)** (`/debts`) | `Seq Scan` | 456 blks / **3,853 ms** | `Bitmap Index Scan (idx_debt_user_paid)` | 3 blks / **0,155 ms** | **24,9×** (`-99,3%` buffers) |
| **Q4: `Debt` (`userId`)** (`/debts/all`) | `Seq Scan` | 456 blks / **2,734 ms** | `Bitmap Index Scan (idx_debt_user_paid)` | 3 blks / **0,107 ms** | **25,6×** (`-99,3%` buffers) |
| **Q5: `Credit` (`userId, paid=false`)** (`/credits`) | `Seq Scan` | 456 blks / **3,000 ms** | `Bitmap Index Scan (idx_credit_user_paid)` | 3 blks / **0,132 ms** | **22,7×** (`-99,3%` buffers) |
| **Q6: `User` por `token`** (`/reset-password`) | `Seq Scan` | 18 blks / **0,137 ms** | `Index Scan (idx_user_token)` | 2 blks / **0,048 ms** | **2,9×** |

### 2.2 Comparativo sob Carga Real (`pg_stat_statements`, 50 VUs, 20s)

| Query (`pg_stat_statements`) | Média SEM Índice | Total SEM Índice (20s) | Buffers Hit SEM | Média COM Índice | Total COM Índice (20s) | Buffers Hit COM | Speedup SQL |
|---|---:|---:|---:|---:|---:|---:|---:|
| `SELECT ... FROM "Session" WHERE token = $1` | **4,473 ms** | 23.452,4 ms | 4.299.260 | **0,033 ms** | 199,6 ms | 24.040 | **135,5×** |
| `SELECT ... FROM "Transaction" WHERE userId = $1` | **9,201 ms** | 14.952,0 ms | 2.016.625 | **0,226 ms** | 407,1 ms | 9.087 | **40,7×** |
| `SELECT ... FROM "Credit" WHERE userId = $1 AND paid = $2` | **5,047 ms** | 6.616,8 ms | 597.816 | **0,038 ms** | 57,1 ms | 4.539 | **132,8×** |
| `SELECT ... FROM "Debt" WHERE userId = $1 AND paid = $2` | **4,993 ms** | 6.465,7 ms | 590.520 | **0,037 ms** | 56,2 ms | 4.560 | **134,9×** |
| `SELECT ... FROM "Debt" WHERE userId = $1` | **3,594 ms** | 3.636,9 ms | 461.472 | **0,044 ms** | 51,9 ms | 3.528 | **81,7×** |
| **TOTAL Banco de Dados** | — | **55.124 ms** | **7.965.693** | — | **772 ms** | **45.754** | **71,4× (-98,6%)** |

- **Impacto End-to-End (HTTP k6, 50 VUs):** Throughput subiu de **251,09 RPS -> 287,79 RPS (+14,6%)** e p99 caiu de **333,70 ms -> 246,22 ms (-26,2%)**.
- **Insight crítico:** Embora o tempo total de banco tenha caído **71,4×** (de `55,1s` para `0,77s`), o throughput HTTP subiu apenas `+14,6%` porque, eliminado o gargalo do PostgreSQL, **100% da saturação migrou para o processo Node.js** (desvendado na Etapa 3: `jsonwebtoken@9` + serialização Prisma/JSON).

---

## 3. Experimento de Pool de Conexões Prisma (`connection_limit`, 100 VUs, 15s)

Variando `connection_limit` via `DATABASE_URL` (sem alterar código):

| `connection_limit` | Throughput (RPS) | p50 (ms) | p95 (ms) | p99 (ms) | Máx (ms) | Erros |
|---:|---:|---:|---:|---:|---:|---:|
| **`2`** | **310,99** | **274,50** | **381,34** | **434,16** | 4.627,43 | 0,00% |
| **`5`** | 272,40 | 317,26 | 392,97 | 2.195,29 | 6.113,37 | 0,00% |
| `13` (default Prisma) | 252,43 | 317,83 | 474,44 | 2.378,23 | 6.228,80 | 0,00% |
| `25` | 239,64 | 331,57 | 440,26 | 2.592,44 | 2.721,71 | 0,00% |
| **`50`** | **182,05** | 355,29 | 432,26 | **5.209,08** | 5.394,85 | 0,00% |

- **Descoberta contraintuitiva (Universal Scalability Law):** Um pool grande (`connection_limit=50`) **reduziu o throughput em 41%** e **piorou o p99 em 12× (`5,21s` vs `0,43s`)** em relação a `connection_limit=2`.
- **Explicação técnica:** Com índices ativos, cada consulta dura apenas `0,03–0,22 ms`. Pool reduzido (`2` a `5` conexões por réplica Node) atua como **backpressure natural**, impedindo que 50 queries simultâneas despejem resultados massivos ao mesmo tempo sobre a single-thread do V8/GC e evitando troca de contexto entre 50 processos backend do PostgreSQL.
- **Recomendação:** Configurar `connection_limit=5&pool_timeout=10` por instância do backend (além de ser essencial para futura escalabilidade horizontal com Kubernetes).

---

## 4. Contenção de Locks e Transações Longas (`pg_locks` & `pg_stat_activity`)

No experimento D, uma transação longa segurou um lock de linha (`UPDATE "Debt" WHERE id = 1` + `pg_sleep(4)`) enquanto outra sessão tentou atualizar a mesma dívida. Captura real em `pg_stat_activity JOIN pg_locks`:
- **PID 3128 (blocker):** `state = active`, `locktype = transactionid`, `mode = ExclusiveLock`, `granted = t`, `xact_sec = 1.01s`.
- **PID 3135 (waiter):** `state = active`, **`wait_event_type = Lock`**, **`wait_event = transactionid`**, `mode = ShareLock`, **`granted = f`** — completamente bloqueado até o `COMMIT` do PID 3128.
- **Impacto no `coin-manager`:** Embora o código atual não mantenha transações longas (pelo contrário, omite `$transaction` onde deveria usar!), operações concorrentes na mesma linha `Debt`/`Credit` ou futuras transações que incluam chamadas externas (como `emailService.sendEmail` dentro de uma transação) bloqueariam o pool rapidamente. Sempre configurar `lock_timeout = '3s'` e `idle_in_transaction_session_timeout = '10s'` no PostgreSQL.

## 5. O que Exige Modificação de Código (Documentado, Não Aplicado)
1. **Declarar os 6 índices em `back-end/prisma/schema.prisma`** (`@@index([token])` em `Session`, `@@index([userId])` em `Transaction`, `@@index([userId, paid])` em `Debt` e `Credit`, etc.) e gerar migration oficial (`npx prisma migrate dev`).
2. **Eliminar consultas duplicadas:** Remover `authenticateToken` duplicado em `transaction-router.ts`, retornar o objeto já buscado em `checkUserIdByDebtId`/`checkUserIdByCreditId` (cortando 50% das leituras em `getById` e `payment`), e adicionar `await` (ou remover a redundância já validada pelo JWT/Session) em `checkUserById`.
3. **Adicionar paginação obrigatória** (`take`/`skip` ou cursor + `orderBy: { createdAt: 'desc' }`) nos endpoints de listagem e política de expiração/limpeza na tabela `Session`.
