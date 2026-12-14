# Etapa 1 — Relatório de Baseline (Observabilidade e Metodologia)

> **Regra respeitada:** Todos os experimentos foram conduzidos contra a aplicação **original sem nenhuma modificação no código-fonte** (`coin-manager-node:latest`, `coin-manager-frontend:latest`, `postgres:17-alpine`), em ambiente Docker isolado (`coin-manager-perf`).

## 1. Ambiente de Teste e Metodologia

- **Host:** AMD Ryzen 5 2600 (6 núcleos físicos / 12 threads @ 3,4 GHz), 46 GiB RAM, Linux.
- **Stack sob teste:** Nginx (`perf_frontend` / `coin-manager-frontend:latest`) -> Node.js 20 + Express 4 + Prisma 4 (`perf_node` / `coin-manager-node:latest`) -> PostgreSQL 17 (`perf_postgres` / `postgres:17-alpine`, com `pg_stat_statements` habilitado via flag de inicialização).
- **Gerador de carga:** `grafana/k6:latest` em container na mesma rede Docker (`perf_k6`), coletando `docker stats`, `pg_stat_activity`, `pg_stat_statements` e carga de host a cada 1 segundo.
- **Bateria executada:**
  1. **Smoke test** (1 VU, 5 iterações, fluxo completo de auth/reads/writes).
  2. **Perfil isolado por endpoint** (30 VUs por endpoint; 20 VUs em `/auth/sign-in`).
  3. **Rampa limpa (sem crescimento de tabela)** (5 -> 10 -> 25 -> 50 -> 100 -> 150 -> 200 VUs, 10s/degrau) para identificar o teto real de RPS e o ponto de inflexão.
  4. **Rampa mista (leitura + escrita) com e sem `/auth/sign-in`** (10 -> 200 VUs) para medir degradação por acúmulo de registros.
  5. **Consistência (repetibilidade)**: 3 execuções consecutivas idênticas (50 VUs, 20s) + comparação direta ao Node (`http://node:5000`) vs via Nginx (`http://frontend/api`).
  6. **Stress test** (100 -> 200 -> 300 -> 400 VUs).

![Throughput vs Latência por VUs](./charts/stage1_throughput_latency.svg)

---

## 2. Resultados Quantitativos

### 2.1 Smoke Test (1 VU, 5 iterações)
- **Status:** 100% sucesso (`65/65` checks, `0.00%` falhas, `60` requests).
- **Latência:** `min = 0,71 ms` | `p50 = 9,42 ms` | `p90 = 16,80 ms` | `p95 = 228,80 ms` | `p99 = 234,63 ms` | `max = 234,99 ms`.
- **Diagnóstico imediato:** Mesmo com 1 único usuário, `p95/p99` salta para `~235 ms` devido ao `bcrypt.compare` (cost factor 12) em `POST /auth/sign-in`.

### 2.2 Capacidade Máxima (RPS) e Ponto de Inflexão — Rampa Limpa (Base Seeded)

| VUs | Requisições (10s) | Throughput (RPS) | p50 (ms) | p95 (ms) | p99 (ms) | Máx (ms) | Erros |
|---:|---:|---:|---:|---:|---:|---:|---:|
| **5** | 4.123 | 412,3 | 11,52 | 15,73 | 18,28 | 161,88 | 0,00% |
| **10** | 4.377 | **437,7** | **21,74** | **27,99** | **33,22** | 48,50 | 0,00% |
| **25** | 4.224 | 422,4 | 59,47 | 68,84 | 73,07 | 80,57 | 0,00% |
| **50** | 4.197 | 419,7 | 120,47 | 134,12 | 140,41 | 144,99 | 0,00% |
| **100** | 4.113 | 411,3 | 245,22 | 270,90 | 312,01 | 329,84 | 0,00% |
| **150** | 4.427 | 442,7 | 345,37 | 388,65 | 400,29 | 404,19 | 0,00% |
| **200** | 4.642 | **464,2** | 448,56 | 495,01 | 518,35 | 522,19 | 0,00% |

- **Capacidade máxima (leitura autenticada em base limpa):** **~438–464 RPS**.
- **Ponto de inflexão:** **10 VUs**. Acima de 10 VUs o throughput estabiliza em platô (~420–464 RPS) e a latência passa a crescer linearmente com o número de usuários (`21,7 ms -> 59,5 ms -> 120,5 ms -> 245,2 ms -> 345,4 ms -> 448,6 ms`), confirmando a **Lei de Little** ($L = \lambda \cdot W$).

### 2.3 Degradação por Acúmulo de Dados (Rampa Mista & Stress Test até 400 VUs)

Quando `POST /transactions/store` insere milhares de transações (atingindo ~6.581 linhas / ~1.500 transações por usuário), **`GET /transactions/historic` sem paginação** derruba drasticamente a capacidade:

| Cenário | RPS | p50 (ms) | p95 (ms) | p99 (ms) | Máx (ms) | Dados Recebidos | Erros |
|---|---:|---:|---:|---:|---:|---:|---:|
| Rampa mista s/ auth (10–200 VUs) | **92,28** | 609,59 | 2.178,23 | 2.508,58 | 3.102,19 | 518,1 MB | 0,00% |
| Rampa mista c/ 5% auth (10–200 VUs) | **91,46** | 651,49 | 2.284,46 | 2.779,45 | 3.138,43 | 544,9 MB | 0,00% |
| Stress 100 VUs | ~66 | 1.517,31 | 2.024,99 | 2.196,28 | 2.378,09 | — | 0,00% |
| Stress 200 VUs | ~64 | 3.221,69 | 3.782,67 | 3.992,66 | 4.136,93 | — | 0,00% |
| Stress 300 VUs | ~63 | 4.562,42 | 5.954,32 | 6.695,38 | 7.300,10 | — | 0,00% |
| Stress 400 VUs | **63,08** | 5.810,18 | **8.757,06** | **9.346,23** | 9.649,39 | 398,8 MB | 0,00% |

### 2.4 Latência por Endpoint (Qual apresenta maior p95 e p99?)

![Latência por Endpoint](./charts/stage1_endpoint_latency.svg)

| Endpoint | VUs | p50 (ms) | Média (ms) | p95 (ms) | p99 (ms) | Máx (ms) | Causa Raiz Principal |
|---|---:|---:|---:|---:|---:|---:|---|
| **`POST /auth/sign-in`** | 20 | **1.060,59** | 1.026,68 | **1.094,03** | **1.116,23** | 1.128,01 | `bcrypt.compare` (cost 12) saturando `UV_THREADPOOL_SIZE=4` (~19,5 RPS máx.) |
| **`POST /debts/payment/:id`** | 30 | 251,59 | 275,17 | **462,51** | **578,22** | 738,05 | 6 queries sequenciais (2× `getDebtById` duplicado + `UPDATE` + `checkUserById` + `INSERT Transaction`) + contenção de lock na mesma linha |
| **`POST /transactions/store`** | 30 | 102,95 | 111,50 | **171,03** | **290,26** | 509,24 | **Bug de middleware duplicado:** `authenticateToken` roda **2×** (`.all('/*', authenticateToken)` + `.post('/store', authenticateToken, ...)`) |
| `GET /credits` | 30 | 41,90 | 50,16 | 99,21 | 108,50 | 156,52 | `jwt.verify` + `Session` lookup + `Credit` findMany |
| `GET /transactions/historic` | 30 | 78,44 | 71,96 | 92,26 | 97,43 | 132,88 | Cresce de 92 ms (25 linhas) para >6.700 ms sem paginação |
| `GET /credits/all` | 30 | 72,49 | 72,09 | 85,59 | 96,16 | 104,69 | Sem paginação |
| `GET /debts` | 30 | 24,56 | 26,77 | 64,95 | 69,15 | 83,60 | `Session` lookup + `Debt` findMany |
| `GET /debts/all` | 30 | 15,02 | 20,32 | 53,33 | 61,89 | 100,34 | `Session` lookup + `Debt` findMany |
| `GET /health` | 30 | 10,15 | 12,07 | 23,49 | 30,30 | 50,38 | Sem I/O — porém causou exaustão de portas efêmeras no Nginx! |

### 2.5 Consistência e Repetibilidade (3 Runs Idênticos @ 50 VUs, 20s) + Nginx vs Node Direto

| Execução | RPS | p50 (ms) | p95 (ms) | p99 (ms) | Erros |
|---|---:|---:|---:|---:|---:|
| Nginx Run 1 | 73,60 | 634,88 | 1.006,33 | 1.172,23 | 0,00% |
| Nginx Run 2 | 70,51 | 639,39 | 1.099,40 | 1.242,87 | 0,00% |
| Nginx Run 3 | 71,69 | 640,79 | 1.083,45 | 1.313,80 | 0,00% |
| **Média ± DP (CV%)** | **71,93 ± 1,56 (CV = 2,17%)** | **638,35 ± 3,09** | **1.063,06 ± 49,7** | **1.242,97 ± 70,8** | **0,00%** |
| Direto Node (`:5000`) | 61,35 | 718,05 | 1.252,20 | 2.788,04 | 0,00% |

- **Consistência comprovada:** Coeficiente de variação (**CV = 2,17%**) indica alta reprodutibilidade estatística.
- **Nginx vs Node direto:** Em carga moderada com respostas grandes (~90 KB), o Nginx (`cpu_avg = 2,6%`) **não** foi o gargalo e até ajudou no buffering de resposta (`71,9 RPS` vs `61,3 RPS` direto). **Porém**, em rajadas de alta taxa (`GET /health` a >2.500 RPS), o `front-end/nginx.conf` sem `upstream keepalive` esgotou todas as ~28.232 portas efêmeras em `TIME_WAIT`, gerando **30.435 erros HTTP 502 (`connect() failed (99: Address not available)`)** no cenário imediatamente seguinte!

---

## 3. Telemetria de Containers, PostgreSQL e Gargalo Identificado

| Container / Métrica | Rampa Mista (10–200 VUs) | Stress (100–400 VUs) | Endpoint Profile (c/ `/health`) |
|---|---|---|---|
| **`perf_node` CPU (média / máx)** | **440,0% / 689,1%** | **710,2% / 831,2%** | 108,0% / 408,4% |
| `perf_node` Memória (média / máx) | 123,3 / 135,4 MiB | 134,8 / 142,9 MiB | 109,0 / 153,1 MiB |
| `perf_postgres` CPU (média / máx) | 10,2% / 18,4% | 9,2% / 14,1% | 7,7% / 32,6% |
| `perf_postgres` Memória (máx) | 91,8 MiB | 85,5 MiB | 81,9 MiB |
| `perf_postgres` Conexões (`pg_stat_activity`) | média 13,0 / **máx 13** | média 13,0 / **máx 13** | média 6,6 / **máx 13** |
| `perf_frontend` (Nginx) CPU (média / máx) | 2,7% / 3,6% | 2,6% / 4,6% | **206,0% / 1.070,8%** (rajada `/health`) |
| **`perf_k6` CPU (média / máx)** | **6,0% / 14,9%** | **5,8% / 18,7%** | 14,7% / 59,9% |
| `perf_k6` Memória (máx) | 152,4 MiB | 256,0 MiB | 58,9 MiB |

### Respostas Diretas às Investigações da Etapa 1
1. **Qual a capacidade máxima de RPS?** **438–464 RPS** (leitura em base limpa), **63–92 RPS** com histórico de transações crescendo (~1.500 linhas/usuário), e **~19,5 RPS** em `POST /auth/sign-in`.
2. **Em qual quantidade de usuários a latência começa a crescer?** A partir de **10 VUs** (ponto de inflexão exato).
3. **Qual endpoint apresenta maior p95 e p99?** `POST /auth/sign-in` (`p95 = 1.094 ms`, `p99 = 1.116 ms`), seguido por `POST /debts/payment/:id` (`p95 = 462,5 ms`, `p99 = 578,2 ms`) e `POST /transactions/store` (`p95 = 171,0 ms`, `p99 = 290,3 ms`); sob crescimento da tabela, `GET /transactions/historic` ultrapassa `6.700 ms`.
4. **Onde está o gargalo (Node.js, PostgreSQL, Nginx ou infraestrutura)?**
   - **Gargalo primário:** **Node.js + Prisma 4 Rust Query Engine** (`perf_node` consumindo **689%–831% CPU** enquanto o PostgreSQL ficou em apenas **9%–18% CPU**), causado por: (a) serialização de 4,2 milhões de linhas sem paginação no `Transaction`, (b) `jsonwebtoken@9` (investigado na Etapa 3), e (c) `bcrypt` cost 12 em `/auth/sign-in`.
   - **Gargalo secundário no Nginx:** Ausência de `upstream keepalive` em `front-end/nginx.conf` causa exaustão de portas efêmeras (`502 Bad Gateway`) acima de ~2.500 RPS.
   - **Pool Prisma default:** Fixado em **13 conexões** (`6 núcleos físicos × 2 + 1`).
5. **A máquina que executa o k6 está limitando o teste?** **Não.** O container `perf_k6` consumiu apenas **5,8%–18,7% de CPU** (em uma máquina de 1.200% de capacidade / 12 threads) e no máximo **256 MiB** de 46 GiB de RAM.

## 4. Limitações Encontradas e O que Exige Modificação de Código
- **Sem alterar código:** Foi possível instrumentar toda a observabilidade (`docker stats`, `pg_stat_statements`, `pg_stat_activity`, k6) e reproduzir todos os cenários com 100% de fidelidade.
- **Correções que exigem alteração no código do projeto (não aplicadas por regra):**
  - Remover o `authenticateToken` duplicado em `back-end/src/routers/transaction-router.ts` (linhas 30, 66 e 90) — comprovado por `10.539` consultas em `Session` para apenas `9.434` requisições HTTP (`+1.105` consultas redundantes para `1.108` escritas).
  - Adicionar paginação (`take`/`skip` ou cursor) em `GET /transactions/historic`, `GET /debts/all` e `GET /credits/all`.
  - Configurar `upstream keepalive 64;` e `proxy_http_version 1.1; proxy_set_header Connection "";` em `front-end/nginx.conf` e `nginx/nginx.conf`.
