# Etapa 3 — Node.js e Concorrência (Runtime e Processamento)

> **Regra respeitada:** Todo o profiling de CPU, Event Loop Delay, Memória e Garbage Collection foi coletado **sem alterar uma única linha do código-fonte do projeto**, utilizando injeção não-invasiva via comando do container (`node --require /probe/probe.js --cpu-prof --cpu-prof-dir=/probe-out dist/server.js`) e variável de ambiente `UV_THREADPOOL_SIZE`.

## 1. Profiling de CPU do V8 (`--cpu-prof`) — Descoberta Crítica

Analisando `42.861` amostras de CPU (`46,04s` totais; `20,65s` de CPU ativa na main thread, `25,39s` idle) durante carga de leitura (50 VUs) + autenticação:

![Hotspots de CPU V8 e UV_THREADPOOL_SIZE](./charts/stage3_cpu_hotspots_and_uv.svg)

| Ranking | Função / Símbolo V8 | Origem | Tempo Próprio | % Total | % CPU Ativa | Diagnóstico |
|---:|---|---|---:|---:|---:|---|
| **#1** | **`createPublicKey`** | `node:internal/crypto/keys:609` | **13.226,1 ms** | 28,73% | **64,0%** | **GARGALO PRINCIPAL!** `jsonwebtoken@9.0.0` recebe `process.env.JWT_SECRET` como `string`, tenta fazer parse como chave pública PEM OpenSSL em C++ (falha e lança exceção interna capturada) **em TODA requisição autenticada**! |
| **#2** | **`stringify`** | `express/lib/response.js:1154` | **1.163,4 ms** | 2,53% | **5,6%** | `JSON.stringify` síncrono de arrays grandes (525+ transações sem paginação) bloqueando a main thread. |
| **#3** | **`parseEngineResponse` + `request` + `DateTime`** | `@prisma/client/runtime/library.js` | **1.082,9 ms** | 2,35% | **5,2%** | Desserialização N-API/JSON entre Prisma 4 Rust Query Engine e objetos JS/Date do V8. |
| #4 | `writev` | `(native)` | 291,7 ms | 0,63% | 1,4% | Escrita de buffers HTTP de resposta no socket TCP. |
| #5 | `(garbage collector)` | `(native)` | 210,0 ms | 0,46% | 1,0% | Coleta de objetos efêmeros alocados por Prisma + `JSON.stringify`. |
| #6 | `authenticateToken` | `dist/middlewares/authentication-middleware.js:33` | 143,9 ms | 0,31% | 0,7% | Overhead direto do middleware (que ainda roda 2× em `/transactions/store`). |

> **Impacto da Descoberta #1 (`jsonwebtoken@9`):** Converter `process.env.JWT_SECRET` uma única vez na inicialização com `crypto.createSecretKey(Buffer.from(process.env.JWT_SECRET))` (ou passar `Buffer.from(...)` + especificar `{ algorithms: ['HS256'] }`) elimina **64% da CPU da main thread do Node.js** em todas as rotas autenticadas! Essa correção exige alteração em `authentication-middleware.ts` e `authentication-service/index.ts`, portanto está documentada na Seção 5 e não foi aplicada ao código original.

---

## 2. Event Loop Delay, Memória e Garbage Collection (`probe.js`)

Métricas coletadas em intervalos de 1 segundo via `perf_hooks.monitorEventLoopDelay({ resolution: 10 })`, `PerformanceObserver(['gc'])` e `process.memoryUsage()`:

| Carga | Event Loop Delay p95 (média / máx) | Event Loop Spike Máx | RSS (média / máx) | Heap Used (média / máx) | Eventos GC | Tempo Total GC / Pausa Máx |
|---|---:|---:|---:|---:|---:|---:|
| **Leituras (50 VUs, 20s)** | **58,38 ms / 96,34 ms** | **116,65 ms** | 129,8 / 145,0 MiB | 28,8 / 40,4 MiB | **90** (70 minor, 10 major, 10 incr) | 165,13 ms / 10,34 ms |
| **Auth `bcrypt` (`UV=4`, 20 VUs)** | 10,74 ms / 10,89 ms | 18,14 ms | 125,0 / 143,8 MiB | 25,6 / 35,1 MiB | 102 (78 minor, 12 major, 12 incr) | 193,65 ms / 10,99 ms |
| **Auth `bcrypt` (`UV=12`, 20 VUs)** | 15,38 ms / 36,73 ms | 75,89 ms | 123,5 / 132,2 MiB | 29,6 / 38,0 MiB | 20 (16 minor, 2 major, 2 incr) | 111,49 ms / 16,79 ms |

### Análise de Runtime
- **Event Loop bloqueado nas leituras:** `p95 = 96,34 ms` (máx `116,65 ms`) — limiar saudável em produção é `<20 ms`. A causa direta é a combinação de `jwt.verify` (`createPublicKey` síncrono) + `JSON.stringify` de 525 objetos por requisição na mesma thread.
- **Memória e Vazamento (Memory Leak):** RSS estabilizou entre `123–145 MiB` e `HeapUsed` entre `25–40 MiB` (sem crescimento monotônico). Não há vazamento clássico de heap, mas há **alta taxa de alocação de curto prazo** (`90 ciclos de GC em 20s`, ~4,5 GCs/s, com pausas major de até `10,3 ms`) devido à materialização de listas não paginadas.

---

## 3. Operações CPU-Bound (`bcrypt`) e `UV_THREADPOOL_SIZE` (Otimização Sem Alterar Código!)

Testando `POST /auth/sign-in` (20 VUs, 15s) alterando **apenas** a variável de ambiente `UV_THREADPOOL_SIZE`:

| Configuração | Throughput (RPS) | Latência p50 | Latência p95 | Latência p99 | Erros |
|---|---:|---:|---:|---:|---:|
| `UV_THREADPOOL_SIZE=4` (padrão Node.js) | **18,40 RPS** | 1.080 ms | 1.090 ms | 1.100 ms | 0,00% |
| **`UV_THREADPOOL_SIZE=12`** (6 cores / 12 threads) | **39,29 RPS (+113,5%)** | **481,8 ms (-55,4%)** | **662,4 ms (-39,2%)** | 1.160 ms | 0,00% |

- **Resultado comprovado sem tocar no código:** Apenas configurar `UV_THREADPOOL_SIZE=12` no container dobrou a capacidade de login (**2,14× RPS**) e cortou a latência mediana pela metade!

---

## 4. Micro-Benchmarks: Síncrono vs Assíncrono, Serialização JSON e Worker Threads

Executado dentro de `node:20-alpine` (`runtime-probe/microbench-node.js`):

### 4.1 Processamento Síncrono vs Assíncrono (libuv) vs Worker Threads (20 hashes CPU-heavy)

| Estratégia | Tempo Total (ms) | Ticks de 10ms Esperados | Ticks Observados | Event Loop p95 | Avaliação |
|---|---:|---:|---:|---:|---|
| **Síncrono (`pbkdf2Sync`)** | 2.393 ms | 239 | **0 (100% congelado!)** | ∞ (bloqueado) | Catastrófico para APIs — congela health checks e demais usuários. |
| **Assíncrono libuv (`UV=4`)** | 3.946 ms | 394 | **390 (99,0%)** | 5,27 ms | Event Loop responsivo, porém limitado a 4 threads. |
| **Assíncrono libuv (`UV=12`)** | **3.423 ms** | 342 | **338 (98,8%)** | 5,33 ms | **Ótimo para `bcrypt`/C++ nativo:** sem overhead de IPC/spawn. |
| **Worker Threads (6 workers)** | 3.380–3.604 ms | 338–360 | **333–354 (98,5%)** | 5,35–5,48 ms | Desempenho equivalente ao libuv `UV=12`, com maior complexidade e memória (~15–25 MiB/worker). |

### 4.2 Escalabilidade da Serialização `JSON.stringify` (Impacto de Listagens Sem Paginação)

| Linhas por Resposta | Tamanho do Payload | Tempo Médio `JSON.stringify` | Teto Teórico (1 thread) |
|---:|---:|---:|---:|
| 25 transações (seed inicial) | 4,05 KB | 0,039–0,065 ms | 15.500–25.300 RPS |
| 500 transações | 82,26 KB | 0,437–0,500 ms | 2.000–2.290 RPS |
| 5.000 transações | 832,31 KB | 4,36–4,81 ms | 208–229 RPS |
| **25.000 transações** | **4,10 MB** | **20,69–21,18 ms** | **47–48 RPS** |

### 4.3 Quando Worker Threads são Justificados no `coin-manager`?
- **NÃO justificado** para `bcrypt` (a biblioteca nativa já usa a threadpool C++ da `libuv`; ajustar `UV_THREADPOOL_SIZE` + reduzir custo de `12 -> 10` entrega ganho superior sem overhead de workers).
- **JUSTIFICADO apenas** se forem adicionadas funcionalidades puramente JS/CPU-bound no futuro, como: exportação de relatórios financeiros em CSV/PDF/XLSX de dezenas de milhares de transações, cálculos complexos de projeção de juros/amortização em lote, ou compressão/criptografia JS customizada.

## 5. O que Exige Modificação de Código (Documentado, Não Aplicado)
1. **Corrigir `jwt.verify` / `jwt.sign` (`authentication-middleware.ts` e `authentication-service/index.ts`):** pré-instanciar `const JWT_KEY = crypto.createSecretKey(Buffer.from(process.env.JWT_SECRET))` no boot e passar `{ algorithms: ['HS256'] }` — elimina **64% do tempo ativo da CPU V8**.
2. **Revisar cost factor do `bcrypt`** de `12` (`~235 ms`) para `10` (`~60 ms`, OWASP-compliant para APIs interativas) -> quadruplica o teto de login de `~39 RPS` para `~155 RPS`.
3. **Paginar `/transactions/historic`, `/debts/all`, `/credits/all`** para limitar `JSON.stringify` a payloads `<10 KB` (20–50 itens/página).
4. **Atualizar Prisma 4 -> Prisma 5/6** (reduz drasticamente o overhead de serialização N-API/JSON do Query Engine).
