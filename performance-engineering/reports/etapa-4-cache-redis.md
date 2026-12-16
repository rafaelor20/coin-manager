# Etapa 4 — Cache e Redução de Consultas (Redis e Estratégias de Cache)

> **Regra respeitada:** Sem modificar o código-fonte do `coin-manager`, implementamos uma **camada experimental não-invasiva de Cache-Aside com Redis 7** (`performance-engineering/experimental-gateway/server.js`) posicionada como reverse proxy/sidecar à frente do backend original (`perf_node`), implementando Cache-Aside, TTL, invalidação orientada a escrita, proteção Single-Flight contra Cache Stampede e telemetria de Hit Ratio.

## 1. Mapeamento de Consultas Repetitivas e Elegibilidade para Cache

| Endpoint / Consulta | Frequência | Elegível a Cache? | Estratégia Recomendada | Chave / Invalidação |
|---|---|---|---|---|
| `Session` lookup (`authenticateToken`) | **100% das reqs autenticadas** (2× em `/transactions/store`) | **Sim (prioridade máxima)** | Cache-Aside curto (TTL 60–300s) | `session:<sha256(token)>` (exige modificação no middleware) |
| `GET /transactions/historic` | Muito alta (~35% tráfego) | **Sim** | Cache-Aside + Invalidação em escrita | `cache:<userId>:<tokHash>:/transactions/historic`, TTL 30s; invalidar em `POST/DELETE /transactions/*`, `POST /debts/payment/*`, `POST /credits/payment/*` |
| `GET /debts` e `GET /debts/all` | Alta (~30% tráfego) | **Sim** | Cache-Aside + Invalidação em escrita | Invalidar em `POST/DELETE /debts/*` |
| `GET /credits` e `GET /credits/all` | Alta (~25% tráfego) | **Sim** | Cache-Aside + Invalidação em escrita | Invalidar em `POST/DELETE /credits/*` |
| `POST /auth/sign-in`, pagamentos, escritas | Escritas / mutações | **Não (bypass)** | Sempre executam no origin e disparam invalidação | `SMEMBERS userkeys:<userId>` -> `DEL` |

---

## 2. Resultados Experimentais (Redis 7 + Gateway Experimental)

![Impacto do Redis Cache-Aside e Stampede](./charts/stage4_redis_cache_impact.svg)

### 2.1 Comparativo: Sem Cache vs Cache-Aside Warm vs Misto (90% Leitura / 10% Escrita + Invalidação) — 50 VUs, 20s

| Cenário | Throughput (RPS) | p50 (ms) | p95 (ms) | p99 (ms) | Hit Ratio | Chamadas Upstream | Queries PostgreSQL | Tempo Total DB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Sem Cache (PostgreSQL direto)** | **247,43** | 181,58 | 249,46 | 386,37 | 0,00% | 5.186 | 10.397 | 751,32 ms |
| **Cache-Aside Warm (TTL=30s)** | **5.706,95 (23,1×)** | **7,94 (-95,6%)** | **11,58 (-95,4%)** | **14,19 (-96,3%)** | **99,99%** | **12 (-99,8%)** | **39 (-99,6%)** | **2,55 ms (-99,7%)** |
| **Mix 90% Leitura / 10% Escrita + Invalidação** | **2.187,13 (8,8×)** | **8,36 (-95,4%)** | **69,95 (-72,0%)** | **87,08 (-77,5%)** | **93,64%** (+16.715 coalesced) | 6.016 (4.483 writes + 1.533 misses) | 38.950 (8,8× mais volume!) | 1.547,09 ms |

### 2.2 Impacto Direto: Cache Hit vs Cache Miss (Cenário Misto)
- **Cache Hit (`X-Cache: HIT`):** `p50 = 3,31 ms` | `p95 = 7,98 ms`.
- **Cache Miss (`X-Cache: MISS`):** `p50 = 49,24 ms` | `p95 = 69,05 ms`.
- **Diferença:** Um **Cache Hit é 14,9× mais rápido** na mediana e **8,7× mais rápido** no p95 do que um Cache Miss.

### 2.3 Evitando Dados Desatualizados — Prova de Invalidação Orientada a Escrita
Teste funcional automatizado (`results/stage4/invalidation_proof.txt`):
1. `GET /transactions/historic` -> `2.003` registros (`X-Cache: MISS`, gravado no Redis com TTL 30s + índice `SADD userkeys:1 <key>`).
2. `GET /transactions/historic` -> `2.003` registros (`X-Cache: HIT` instantâneo).
3. `POST /transactions/store` -> cria nova transação e dispara `SMEMBERS userkeys:1` -> `DEL` de todas as chaves do usuário.
4. `GET /transactions/historic` -> **`2.004` registros (`X-Cache: MISS`)** — **consistência imediata (read-your-own-writes), zero dados obsoletos!**
5. Como salvaguarda extra contra falhas de invalidação, todas as chaves possuem **TTL máximo de 30s**.

### 2.4 Experimento de Cache Stampede (80 VUs Simultâneos em Chave Fria / Expirada)

| Estratégia (80 VUs simultâneos em `GET /transactions/historic`) | Misses no Backend | Coalesced / Hits | Queries PostgreSQL | Tempo Total DB | p50 (ms) | p95 (ms) | Duração da Rajada |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Sem Proteção (`STAMPEDE_LOCK=false`)** | **80** | 0 / 0 | **191** | **304,34 ms** | 2.181,3 | **3.584,9** | 4,3 s |
| **Com Single-Flight Lock (`STAMPEDE_LOCK=true`)** | **1 (-98,8%)** | **50 / 29** | **21 (-89,0%)** | **2,38 ms (-99,2% / 128×)** | **69,1 (-96,8%)** | **112,9 (-96,9% / 31,8×)** | **0,9 s** |

- **Conclusão sobre Stampede:** Sem proteção, a expiração de uma única chave quente sob 80 VUs disparou 80 consultas simultâneas ao Node/PostgreSQL (`p95 = 3,58s`). Com **Single-Flight coalescing**, apenas **1 requisição** foi ao backend (`55 ms`), as demais 79 receberam a resposta coalescida/em cache (`p95 = 112,9 ms`, **31,8× mais rápido** e **128× menos tempo de banco**).

---

## 3. Limitações da Abordagem Sem Alterar Código vs Implementação Nativa
- **O que conseguimos comprovar sem alterar código:** Cache HTTP de resposta por usuário+token+rota, invalidação automática por escopo de usuário em escritas, TTL, e Single-Flight stampede lock no gateway — multiplicando o throughput por **8,8× a 23,1×**.
- **O que exige modificação de código no `back-end` (não aplicado por regra):**
  1. **Cache de sessão dentro de `authenticateToken` (`authentication-middleware.ts`):** no gateway externo, rotas `POST`/`DELETE` ainda repassam ao backend, que continua consultando `SELECT FROM "Session"` no PostgreSQL. Cachear a sessão validada no Redis dentro do middleware elimina essa query também em escritas e miss paths.
  2. **Invalidação granular por entidade/serviço** (ex.: `debtService.debtPayment` invalidar simultaneamente `debts:<userId>` e `transactions:<userId>` usando Redis Pub/Sub ou lock distribuído `SET NX PX` entre múltiplas réplicas quando houver escalabilidade horizontal).
  3. **Segurança da revogação de token:** Como o gateway cacheia por `sha256(token)`, se no futuro for implementado `/auth/logout`, o backend deverá emitir invalidação de chave no Redis para evitar janela de TTL residual.
