# Etapa 8 — Benchmark Final e Estudo de Caso Completo (Antes vs Depois)

> **Regra respeitada:** Todo o ganho medido na **Arquitetura Otimizada (Depois)** foi alcançado **sem modificar uma única linha do código-fonte do projeto** (`back-end/` e `front-end/` intactos), combinando otimizações de banco de dados (DDL de índices + tuning de pool), runtime/infraestrutura e camada experimental de Gateway (Redis Cache-Aside + Invalidação + Single-Flight Stampede Lock + Idempotency-Key + Circuit Breaker + Nginx com `keepalive` e `gzip`).

## 1. Arquiteturas Comparadas (Mesmo Dataset e Mesma Carga)

- **Dataset idêntico:** `1.003` usuários, `50.008` sessões, `100.577+` transações (`500+` para `user@test.com`), `40.072` dívidas, `40.076` créditos.
- **Carga idêntica (`k6/final-benchmark.js`):** 85% leituras (`35% /transactions/historic`, `25% /debts`, `25% /credits`) + 15% escritas (`POST /transactions/store`), em dois degraus: **50 VUs (20s)** seguido de **150 VUs (20s)**.

```mermaid
flowchart LR
    subgraph BEFORE["Arquitetura Original (ANTES)"]
        K1[k6] --> N1["Nginx stock\n(sem keepalive/gzip)"]
        N1 --> A1["Node.js + Prisma\n(pool=13 default)"]
        A1 --> P1["PostgreSQL 17\n(0 indices secundarios)"]
    end
    subgraph AFTER["Arquitetura Otimizada Nao-Invasiva (DEPOIS)"]
        K2[k6] --> N2["Nginx Otimizado\n(keepalive 64 + gzip + timeouts)"]
        N2 --> GW["Experimental Gateway\n(Cache-Aside + Single-Flight +\nIdempotency-Key + Circuit Breaker)"]
        GW --> R2["Redis 7\n(LRU 256MB)"]
        GW --> A2["Node.js + Prisma\n(imagem original, pool=5)"]
        A2 --> P2["PostgreSQL 17\n(6 indices secundarios)"]
    end
```

---

## 2. Resultados Comparativos Completos (Antes vs Depois)

![Benchmark Final Antes vs Depois](./charts/stage8_before_vs_after.svg)

### 2.1 Capacidade, Throughput, Latência e Taxa de Erros

| Métrica | Arquitetura Original (ANTES) | Arquitetura Otimizada (DEPOIS) | Variação / Ganho |
|---|---:|---:|---:|
| **Throughput Agregado (RPS)** | **74,12 RPS** (`3.341` reqs) | **980,49 RPS** (`42.169` reqs) | **+1.222,8% (13,23× mais RPS!)** |
| **Volume de Dados Servido** | 251,7 MB | **4.664,7 MB** (`114 MB/s`) | **18,5× mais volume** |
| **Latência Global p50 (mediana)** | **1.304,97 ms** | **53,81 ms** | **-95,9% (24,3× mais rápida!)** |
| **Latência Global Média** | 1.252,73 ms | 94,98 ms | **-92,4%** |
| **Latência Global p95** | **2.234,34 ms** | **332,12 ms** | **-85,1% (6,7× mais rápida!)** |
| **Latência Global p99** | **2.468,28 ms** | **478,86 ms** | **-80,6% (5,2× mais rápida!)** |
| **Leituras — p50 / p95 / p99** | `1.263,1` / `2.243,6` / `2.486,1 ms` | **`35,6` / `259,8` / `460,2 ms`** | **-97,2% / -88,4% / -81,5%** |
| **Escritas — p50 / p95 / p99** | `1.430,4` / `2.122,9` / `2.263,8 ms` | **`165,0` / `404,6` / `624,5 ms`** | **-88,5% / -80,9% / -72,4%** |
| **Taxa de Erros HTTP** | `0,00%` | `0,00%` | Estável em 0% |
| **Cache Hit Ratio (Gateway/Redis)** | N/A | **`96,31%`** (`23.878` hits + `11.030` coalesced + `1.926` invalidações) | **-82,8% chamadas ao backend** |

### 2.2 Custo de Recursos (CPU, Memória e Carga no PostgreSQL)

| Componente / Métrica | Original (ANTES) | Otimizada (DEPOIS) | Variação |
|---|---:|---:|---:|
| **`perf_node` CPU (média / máx)** | **512,2% / 634,3%** | **181,4% / 234,5%** | **-64,6% CPU no Node!** |
| **`perf_postgres` CPU (média / máx)** | **81,7% / 117,4%** | **22,9% / 32,8%** | **-72,0% CPU no PostgreSQL!** |
| **PostgreSQL Tempo Total SQL** | **37.992,4 ms** (média `1,773 ms`) | **2.550,4 ms** (média `0,277 ms`) | **-93,3% tempo de DB (14,9× menos!)** |
| `perf_frontend` / `perf_nginx_opt` CPU média | 2,8% | 28,5% (servindo 13,2× mais tráfego + gzip) | +25,7 pp |
| `perf_gateway` CPU média / Memória máx | N/A | 77,9% / 94,7 MiB | Novo sidecar |
| `perf_redis` CPU média / Memória máx | N/A | 9,0% / 30,4 MiB | Novo cache |
| **CPU Total da Stack (soma das médias)** | **596,7%** (~6 vCPUs) | **319,7%** (~3,2 vCPUs) | **-46,4% CPU total!** |
| **Eficiência de CPU (CPU% por RPS)** | **`8,05% CPU / RPS`** | **`0,33% CPU / RPS`** | **24,7× mais eficiente em CPU!** |
| **Memória Total da Stack (soma dos picos)** | `231,0 MiB` | `326,4 MiB` (`+95,4 MiB`) | **9,4× mais RPS por MiB de RAM!** |

### 2.3 Comparativo Qualitativo (Confiabilidade, Consistência e Resiliência)

| Dimensão | Original (ANTES) | Otimizada Não-Invasiva (DEPOIS) | Após Backlog de Código (Projetado) |
|---|---|---|---|
| **Capacidade Mista (85R/15W)** | 74 RPS | **980 RPS (13,2×)** | **>2.500 RPS** (com fix `jwt` + paginação) |
| **Capacidade Leitura Pura (Cache Warm)** | 247–464 RPS | **5.707 RPS (23,1×)** | >6.000 RPS |
| **Login (`POST /auth/sign-in`)** | 18,4 RPS (`UV=4`, cost 12) | **39,3 RPS (2,1× com `UV=12`)** | **~155 RPS** (com `bcrypt` cost 10) |
| **Cache Stampede (80 VUs)** | p95 `3.585 ms` (191 queries DB) | **p95 `113 ms` (31,8× mais rápido)** | Igual + distribuído entre réplicas |
| **Retries Duplicados (`Idempotency-Key`)** | 10× cobrança duplicada | **100% protegido (1 cobrança, 9 replays)** | + Protegido em nível de DB |
| **Race Condition (2 dispositivos distintos)** | **5 lost updates / 10× double pay** | Ainda vulnerável sem `$transaction` no código | **100% íntegro** (`$transaction` + `UPDATE WHERE` + `CHECK`) |
| **Queda de PostgreSQL (8s)** | Travamento de `11,2s`, `401` falso, `/health` `200` | **Circuit Breaker fail-fast `0,72 ms` (`503`)** | + `/health/ready` real + `503` no middleware |
| **Rajada HTTP via Nginx** | **30.435 erros `502`** (exaustão de portas) | **0 erros** (`keepalive 64` + `gzip`) | Aplicar no `front-end/nginx.conf` |

---

## 3. Conclusão do Estudo de Caso

1. **Ganhos reais sem alterar uma linha do código atual:** Apenas com engenharia de banco de dados (6 índices secundários + `connection_limit=5`), tuning de runtime (`UV_THREADPOOL_SIZE=12`), Nginx otimizado (`keepalive` + `gzip`) e uma camada externa com Redis (Cache-Aside + Invalidação + Single-Flight + Idempotency-Key + Circuit Breaker), a arquitetura entregou **13,23× mais throughput (`74 -> 980 RPS`)**, reduziu a latência mediana em **95,9% (`1.305 -> 53,8 ms`)**, cortou a latência p95 em **85,1%**, reduziu o tempo de execução do PostgreSQL em **93,3%**, e **consumiu 46,4% MENOS CPU total** (**24,7× mais eficiência computacional por requisição**).
2. **Por que o próximo salto exige mudanças cirúrgicas no código:** Os 6 defeitos estruturais comprovados (bug `createPublicKey` do `jsonwebtoken@9` com 64% da CPU V8, ausência de paginação em `/transactions/historic`, falta de `$transaction`/atomic update em pagamentos, `authenticateToken` duplicado + mascarando queda de DB como `401`, `/health` raso e SMTP síncrono sem timeout) não podem ser eliminados apenas por fora da aplicação. Aplicando o backlog documentado no `RELATORIO-COMPLETO.md`, o `coin-manager` estará pronto para escalar horizontalmente na Etapa 6 (Kubernetes) com integridade financeira total.
