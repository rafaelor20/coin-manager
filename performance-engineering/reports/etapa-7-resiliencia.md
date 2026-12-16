# Etapa 7 — Relatório de Resiliência e Recuperação

> **Nota sobre Etapa 6:** Conforme instrução explícita em `prompt.md`, a **Etapa 6 (Escalabilidade horizontal)** foi **pulada** (reservada para quando Kubernetes for implementado).
>
> **Regra respeitada:** Todos os testes de injeção de falhas foram executados sobre a arquitetura original **sem modificar código do projeto**, e comparados contra a camada experimental não-invasiva de resiliência (`experimental-gateway`: Timeout + Retry com Exponential Backoff/Jitter + Circuit Breaker).

## 1. Resumo das Falhas Injetadas e Comportamento Observado

| Experimento | Falha Injetada | Arquitetura Original (Sem Modificação) | Com Gateway de Resiliência (Timeout + Retry + CB) |
|---|---|---|---|
| **1. PostgreSQL Indisponível** | `docker pause perf_postgres` por 8s sob 10 VUs | Requisições penduradas até **`11.158,6 ms` (11,2s)**; `GET /health` retornou **`200 OK` (2,3 ms)**; `GET /credits` retornou **`401 Unauthorized` após `5,06s`**! | Circuit Breaker abriu (`circuitTrips = 1`) após falhas iniciais e rejeitou **`775` reqs fail-fast em `0,72 ms` (p95 `1,45 ms`)** (`503`, `X-Circuit-State: OPEN`); recuperação automática (`CLOSED`) após unpause (`max ok = 961 ms`, **11,6× menor**)! |
| **2. Latência Artificial no DB** | Proxy TCP injetando `+250 ms` por escrita TCP (30 VUs) | Throughput desabou **-93,2%** (`288 -> 19,49 RPS`); `p50 = 1.197,5 ms`, **`p95 = 4.716,2 ms`**, `max = 5.101,5 ms` (cascata de pool queueing). | Timeout (`1.500–2.500 ms`) + Circuit Breaker interrompem o empilhamento infinito de requisições e protegem o pool. |
| **3. Serviço Externo Lento (SMTP)** | SMTP Tarpit (`8.000 ms` de stall) em `POST /auth/forgot-password` | Request HTTP bloqueada **sincronamente por `8,23 segundos`**, sem timeout nem retry, e retornou **`HTTP 404 Not Found`** (status incorreto)! | Deve ser desacoplado via fila assíncrona + timeout SMTP (exige modificação de código). |
| **4. Reinicialização de Container** | `docker restart perf_node` sob 10 VUs contínuos | **`39` requisições falharam (`502/504`)** durante janela de downtime de **`2.378 ms`** (`p95` erro `1.011 ms` por conexões derrubadas sem graceful shutdown). | Retry com backoff+jitter em `GET` idempotentes absorve reinicializações rápidas; graceful shutdown requer mudança no código. |
| **5. Recriação de Container (`node`) + DNS Nginx** | Recriação de `perf_node` mudando IP interno Docker | **Defeito crítico descoberto em `front-end/nginx.conf`:** `proxy_pass http://node:5000/` resolve DNS apenas no boot -> **100% HTTP `502 Bad Gateway` permanente** até reiniciar o Nginx! | Exige `resolver 127.0.0.11 valid=5s;` + variável de upstream no `nginx.conf` (ou Service DNS no K8s). |

---

## 2. Análise Profunda das Falhas Críticas Encontradas no Código Original

### Falha Crítica #1: Queda do PostgreSQL gera `401 Unauthorized` em massa!
Durante `docker pause perf_postgres`, uma requisição autenticada com token válido para `GET /credits` falhou após `5,06s` retornando **`HTTP 401 Unauthorized`**!
- **Causa raiz** em `back-end/src/middlewares/authentication-middleware.ts` (linhas 15–30):
  ```ts
  try {
    const { userId } = jwt.verify(token, process.env.JWT_SECRET) as JWTPayload;
    const session = await prisma.session.findFirst({ where: { token } });
    ...
  } catch (err) {
    return generateUnauthorizedResponse(res); // Captura PrismaClientKnownRequestError / timeout como 401!
  }
  ```
- **Impacto em produção:** Qualquer instabilidade transitória do banco faz o front-end receber `401` e **deslogar todos os usuários ativos simultaneamente**, causando uma tempestade de logins (`POST /auth/sign-in` com `bcrypt` cost 12 — teto de ~19–39 RPS!) no exato momento em que o sistema tenta se recuperar!

### Falha Crítica #2: Health Check Raso (`GET /health`)
- `back-end/src/app.ts` linha 18 retorna `res.send('OK!')` sem verificar o PostgreSQL (`SELECT 1`).
- Com o banco pausado, `GET /health` continuou respondendo **`200 OK` em `2,3 ms`**. Em Docker/Kubernetes, `readinessProbe` continuará enviando tráfego para pods incapazes de consultar o banco!

### Falha Crítica #3: `emailService.sendEmail` Síncrono, Sem Timeout e Retornando `404`
- `back-end/src/services/email-service/index.ts` recria `nodemailer.createTransport(...)` a cada chamada **sem `connectionTimeout` / `greetingTimeout` / `socketTimeout`**.
- `POST /auth/forgot-password` ficou preso por **`8,23s`** no SMTP tarpit e depois mascarou a falha como **`404 Not Found`**.

### Falha Crítica #4: Mapeamento Incorreto de Erros em `credit-controller.ts`
- `getCredits` e `getAllCredits` capturam qualquer erro genérico (inclusive falha de banco) e retornam **`400 Bad Request`** em vez de delegar ao `next(error)` -> `503 Service Unavailable`.

### Falha Crítica #5: Ausência de Graceful Shutdown e Timeout no Nginx
- `back-end/src/server.ts` não trata `SIGTERM`/`SIGINT` (`server.close()` + `disconnectDB()`), derrubando `39` requisições em voo durante `docker restart` (`2,38s` de indisponibilidade).
- `front-end/nginx.conf` não define `proxy_connect_timeout`, `proxy_read_timeout`, nem `resolver` dinâmico.

---

## 3. Eficácia do Circuit Breaker + Timeout + Retry (Prova Experimental)

Métricas coletadas em `results/stage7/db_outage_cb_gw_metrics.json` durante a pausa de 8s no PostgreSQL:
- **Total de requisições:** `3.352` (`2.567` `200 OK` + `785` `503` fail-fast).
- **Chamadas que atingiram o upstream travado:** apenas `20` timeouts (`10` retries com exponential backoff + jitter) -> após 5 falhas consecutivas, `circuitTrips = 1`.
- **Requisições protegidas pelo Circuit Breaker (`OPEN`):** **`775` rejeições em `0,72 ms` mediana (`p95 = 1,45 ms`)** em vez de travarem por `11.158 ms`!
- **Auto-recuperação:** Após `CB_RESET_MS = 4.000 ms` e retorno do banco, a sonda `HALF_OPEN` teve sucesso e fechou automaticamente o circuito (`circuitState: CLOSED`), restabelecendo 100% de sucesso em `62 ms` após o `unpause`.

## 4. O que Exige Modificação de Código (Documentado, Não Aplicado)
1. **Separar erros de JWT vs erros de Prisma em `authentication-middleware.ts`:** só retornar `401` para `JsonWebTokenError`/`TokenExpiredError` ou `!session`; propagar erros de infraestrutura via `next(err)` -> `503 Service Unavailable`.
2. **Health checks separados (`/health/live` e `/health/ready`)** com `await prisma.$queryRaw\`SELECT 1\`` (timeout 1s) no readiness.
3. **Graceful shutdown em `server.ts`** tratando `SIGTERM`/`SIGINT` (`httpServer.close` + `await disconnectDB()`).
4. **Resiliência no `emailService`:** timeouts explícitos no Nodemailer (`connectionTimeout: 3000`, `socketTimeout: 5000`), reutilização do transporter/pool, circuit breaker (ex.: `opossum`) e envio assíncrono via fila (BullMQ/Redis).
5. **Corrigir `credit-controller.ts`** para usar `next(error)` em vez de `res.status(400)`.
6. **Atualizar `front-end/nginx.conf` e `nginx/nginx.conf`** com `resolver 127.0.0.11 valid=5s`, `keepalive 64`, `proxy_connect_timeout 3s`, `proxy_read_timeout 10s`.
