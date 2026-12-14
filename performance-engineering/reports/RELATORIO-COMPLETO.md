# Relatório Executivo de Engenharia de Performance — Coin Manager

> **Regra cumprida integralmente:** Todas as etapas (1, 2, 3, 4, 5, 7 e 8) foram executadas **sem modificar nenhum arquivo existente do projeto** (`git diff` limpo em `back-end/`, `front-end/`, `nginx/`, `docker-compose*.yml`). Todas as limitações que exigem modificação no código-fonte estão documentadas em detalhe com arquivo, linha, causa raiz comprovada e plano de correção.
>
> **Etapa 6 (Escalabilidade horizontal):** Pulada conforme instrução explícita em `prompt.md` (*"será utilizada apenas quando kubernetes for implementado"*).

---

## 1. Índice de Entregas por Etapa

| Etapa | Tema | Status | Relatório Detalhado | Principais Resultados Medidos |
|---|---|---|---|---|
| **Etapa 1** | Baseline, Observabilidade e Metodologia | Concluída | [etapa-1-baseline.md](./etapa-1-baseline.md) | Teto limpo: **438–464 RPS** (inflexão em **10 VUs**); sob acúmulo cai para **63–92 RPS**; CV repetibilidade **2,17%**; Nginx sem `keepalive` causou **30.435 erros 502**; k6 não limitou (`<19%` CPU). |
| **Etapa 2** | Engenharia de Banco de Dados (PostgreSQL + Prisma) | Concluída | [etapa-2-banco-de-dados.md](./etapa-2-banco-de-dados.md) | 6 índices secundários reduziram o tempo total SQL em **71,4×** (`55,1s -> 0,77s`, `Session` **135,5×** mais rápida); pool ótimo `connection_limit=2–5` (pool `50` piorou p99 **12×** para `5,21s`). |
| **Etapa 3** | Node.js e Concorrência (Runtime & CPU) | Concluída | [etapa-3-nodejs-concorrencia.md](./etapa-3-nodejs-concorrencia.md) | V8 `--cpu-prof` revelou **`jsonwebtoken@9 createPublicKey` consumindo 64,0% da CPU ativa** (Event Loop p95 `96,3 ms`); `UV_THREADPOOL_SIZE=12` dobrou login (**+113,5% RPS**, `-55%` latência). |
| **Etapa 4** | Cache e Redução de Consultas (Redis) | Concluída | [etapa-4-cache-redis.md](./etapa-4-cache-redis.md) | Cache-Aside Warm: **5.707 RPS (23,1×)**, `-99,6%` queries DB; Mix 90/10 c/ invalidação: **2.187 RPS (8,8×)**, zero stale reads; Single-Flight Stampede Lock cortou p95 **31,8×** (`3.585 -> 113 ms`). |
| **Etapa 5** | Concorrência e Consistência (Transações & Integridade) | Concluída | [etapa-5-concorrencia-consistencia.md](./etapa-5-concorrencia-consistencia.md) | Reproduzidos **5 lost updates** e **10× double pay** (`-$5.000` em dívida de `$500`) no backend original; provados **0 erros** com `Idempotency-Key` (Redis), `FOR UPDATE` e `UPDATE ... WHERE`; deadlock reproduzido (`40P01`). |
| **Etapa 6** | Escalabilidade Horizontal | **Pulada** | — | Pulada conforme diretriz do prompt (reservada para Kubernetes). |
| **Etapa 7** | Resiliência e Recuperação | Concluída | [etapa-7-resiliencia.md](./etapa-7-resiliencia.md) | Descobertos `/health` raso (`200` com DB parado), `authenticateToken` retornando **`401` em queda de DB**, SMTP bloqueando `8,23s` -> `404`, e DNS estático do Nginx; Circuit Breaker reduziu erro em outage de `11,2s` para **`0,72 ms`** fail-fast. |
| **Etapa 8** | Benchmark Final (Antes vs Depois) | Concluída | [etapa-8-benchmark-final.md](./etapa-8-benchmark-final.md) | **13,23× mais RPS** (`74,1 -> 980,5 RPS`), **-95,9% p50** (`1.305 -> 53,8 ms`), **-85,1% p95**, **-93,3% tempo DB**, **-46,4% CPU total** (**24,7× mais eficiência CPU/RPS**), `0,00%` erros. |

---

## 2. Gráficos Gerados (Evidência Visual)

- [Etapa 1 — Throughput vs Latência (Ponto de Inflexão)](./charts/stage1_throughput_latency.svg)
- [Etapa 1 — Latência por Endpoint (p50, p95, p99)](./charts/stage1_endpoint_latency.svg)
- [Etapa 2 — Índices PostgreSQL (71,4×) e Pool Sizing](./charts/stage2_indexes_and_pool.svg)
- [Etapa 3 — Hotspots V8 CPU e `UV_THREADPOOL_SIZE`](./charts/stage3_cpu_hotspots_and_uv.svg)
- [Etapa 4 — Redis Cache-Aside e Proteção de Stampede](./charts/stage4_redis_cache_impact.svg)
- [Etapa 8 — Benchmark Final: Antes vs Depois](./charts/stage8_before_vs_after.svg)

---

## 3. Matriz Consolidada: O que Foi Impossível Resolver Sem Modificar o Código Atual

Em estrito cumprimento à regra do `prompt.md`, nenhum arquivo original foi alterado. Abaixo estão os **10 itens que exigem modificação no código-fonte/configuração do projeto**, ordenados por prioridade de impacto em produção:

| Prioridade | Arquivo(s) Afetado(s) | Problema Comprovado Empiricamente | Motivo de Exigir Alteração no Código | Correção Recomendada |
|---|---|---|---|---|
| **P0 (Crítico — Integridade)** | `back-end/src/services/debt-service/index.ts`, `credit-service/index.ts`, `prisma/schema.prisma` | **5 lost updates** e **10× double pay** (`-$5.000` em dívida de `$500`) sob concorrência; falta `prisma.$transaction`, falta checagem `if (paid)` e falta `CHECK (amount >= 0)`. | Gateway externo protege apenas retries com a mesma `Idempotency-Key`; duas requisições simultâneas com chaves distintas precisam de transação ACID + `UPDATE ... WHERE paid = false` no serviço/banco. | Envolver em `prisma.$transaction` com `UPDATE` condicional atômico (ou `SELECT ... FOR UPDATE`), adicionar `CHECK (amount >= 0)` e `IdempotencyKey`. |
| **P0 (Crítico — Resiliência)** | `back-end/src/middlewares/authentication-middleware.ts` | Queda do PostgreSQL retorna **`401 Unauthorized`** após 5s, deslogando todos os usuários e provocando tempestade de logins no retorno. | O bloco `try/catch` do middleware captura erros do Prisma junto com erros de JWT. | Diferenciar `JsonWebTokenError`/`TokenExpiredError` (`401`) de erros Prisma/DB (`next(err)` -> `503 Service Unavailable`). |
| **P0 (Crítico — CPU)** | `back-end/src/middlewares/authentication-middleware.ts`, `authentication-service/index.ts` | `jsonwebtoken@9` consome **64,0% da CPU ativa do V8** em `createPublicKey` tentando parsear `JWT_SECRET` (string) como chave PEM em toda requisição. | Ocorre dentro da chamada `jwt.verify(token, process.env.JWT_SECRET)`. | Pré-criar `crypto.createSecretKey(Buffer.from(process.env.JWT_SECRET))` uma vez no boot e passar `{ algorithms: ['HS256'] }`. |
| **P0 (Crítico — Escalabilidade)** | `back-end/src/repositories/{transaction,debt,credit}-repository/index.ts` | `GET /transactions/historic`, `/debts/all` e `/credits/all` sem paginação derrubam RPS de `464 -> 63 RPS` (`p99 = 9,3s`). | Contrato de query `findMany` sem `take`/`skip`/`cursor` está no repositório/controller. | Adicionar paginação padrão (`take=50`, cursor por `id`/`createdAt DESC`). |
| **P1 (Alto — Banco)** | `back-end/prisma/schema.prisma` + migration | Zero índices secundários -> `Seq Scan` de 8 milhões de buffers (`55,1s` de DB vs `0,77s` com índices — **71,4×**). | DDL aplicado manualmente em `perf_postgres` não persiste em novos ambientes sem migration Prisma. | Adicionar `@@index` em `Session(token)`, `Session(userId)`, `Transaction(userId)`, `Debt(userId, paid)`, `Credit(userId, paid)`, `User(token)` e gerar migration. |
| **P1 (Alto — Rede/Proxy)** | `front-end/nginx.conf`, `nginx/nginx.conf` | Sem `keepalive` causou **30.435 erros `502`** por exaustão de portas efêmeras; sem `resolver` dinâmico causa `502` permanente ao recriar `node`. | Configuração está embutida na imagem/arquivo do repositório. | Configurar `upstream keepalive 64`, `proxy_http_version 1.1`, `Connection ""`, `gzip on`, `resolver 127.0.0.11 valid=5s` e timeouts. |
| **P1 (Alto — Resiliência)** | `back-end/src/app.ts`, `server.ts`, `credit-controller.ts` | `/health` retorna `200` com DB parado; falta graceful shutdown (`39` falhas no restart); `credit-controller` retorna `400` em erro interno. | Comportamento hard-coded na inicialização e nos controllers. | Separar `/health/live` e `/health/ready` (com `SELECT 1`), adicionar handlers `SIGTERM`/`SIGINT` (`server.close` + `disconnectDB`), delegar erros via `next(error)`. |
| **P1 (Alto — Consultas Redundantes)** | `transaction-router.ts`, `transaction-service`, `debt-service`, `credit-service` | `authenticateToken` roda **2×** em `/transactions/store` e `/delete`; `getDebtById`/`getCreditById` rodam **2×**; `checkUserById` chamado **sem `await`** (fire-and-forget); `deleteDebtById` nem deleta a dívida! | Código de rotas e serviços do backend. | Remover middleware duplicado, reaproveitar entidade lida, corrigir `await` e chamar `debtRepository.deleteDebtById`. |
| **P2 (Médio — Auth/Cache)** | `authentication-middleware.ts`, `authentication-service/index.ts`, `users-service/index.ts` | `bcrypt` cost 12 limita login a `18–39 RPS`; sessões crescem infinitamente sem TTL e sem cache de sessão em escritas. | Cost factor e consulta de sessão estão no código TypeScript. | Ajustar `bcrypt` para cost 10, cachear `Session` no Redis dentro do middleware, e adicionar expiração/limpeza de sessões. |
| **P2 (Médio — Externo)** | `back-end/src/services/email-service/index.ts`, `authentication-controller.ts` | `forgot-password` bloqueia `8,23s` em SMTP lento sem timeout e retorna `404`. | Envio síncrono sem timeouts no Nodemailer. | Configurar `connectionTimeout`/`socketTimeout`, circuit breaker e fila assíncrona (BullMQ/Redis). |

---

## 4. Como Reproduzir Todos os Experimentos

Todos os artefatos criados são 100% autocontidos em `performance-engineering/`:
- `performance-engineering/scripts/run-stage1.sh` — Baseline, endpoint profile, repetibilidade e stress
- `performance-engineering/scripts/run-stage2.sh` — Seed de escala, `EXPLAIN (ANALYZE, BUFFERS)`, índices, pool sweep e locks
- `performance-engineering/scripts/run-stage3.sh` — Probe Event Loop/GC/Heap, V8 `--cpu-prof`, `UV_THREADPOOL_SIZE` e micro-benchmarks
- `performance-engineering/scripts/run-stage4.sh` — Redis Cache-Aside, invalidação, freshness proof e Cache Stampede
- `performance-engineering/scripts/run-stage5.sh` — Reprodução de race conditions, Idempotency-Key, locks SQL e deadlock
- `performance-engineering/scripts/run-stage7.sh` — DB pause s/ e c/ Circuit Breaker, latência TCP artificial, SMTP tarpit e container restart
- `performance-engineering/scripts/run-stage8.sh` — Benchmark final comparativo Antes vs Depois
- `performance-engineering/scripts/generate-charts.py` — Geração dos gráficos SVG em `performance-engineering/reports/charts/`
