# Plano de Melhorias — Onboarding e Execução do Projeto

> **Instruções de execução:** Implementar **uma task por vez**, na ordem abaixo. Só avançar para a próxima task após executar e aprovar todos os passos de validação da task atual.

---

## Task 1 — Tornar o seed do banco de dados idempotente

- [x] Concluída

**Objetivo:** Permitir que o seed seja executado múltiplas vezes sem falhar por violação de unicidade (`email`), viabilizando inicialização automática no Docker Compose.

**Arquivos envolvidos:**
- `back-end/prisma/seed.ts`

**O que fazer:**
- Verificar antes se os usuários de seed (`user@test.com`, `user1@example.com`, `user2@example.com`) já existem no banco (ou usar `findUnique` / `upsert`).
- Se já existirem, ignorar a criação (ou logar que o seed já foi aplicado) em vez de lançar erro com `prisma.user.create`.
- Manter os mesmos dados de teste existentes, incluindo `user@test.com` / `qwerasdf`.

**Como testar:**
1. Subir o banco e rodar as migrations normalmente.
2. Executar o seed uma primeira vez (`npm run dev:seed` ou via container) e confirmar que `user@test.com` foi criado.
3. Executar o seed **uma segunda vez** e confirmar que termina com código de saída `0` sem duplicar dados nem lançar erro.

---

## Task 2 — Corrigir interpolação de `DATABASE_URL` nos `.env` de Docker e teste

- [x] Concluída

**Objetivo:** Evitar que comandos do Prisma CLI rodando em containers recebam `DATABASE_URL` literal com `${POSTGRES_USER}` (já que `env_file` do Docker Compose não expande variáveis).

**Arquivos envolvidos:**
- `back-end/.env.compose`
- `back-end/.env.test`

**O que fazer:**
- Substituir a sintaxe interpolada `${POSTGRES_USER}:${POSTGRES_PASSWORD}@${POSTGRES_HOST}:${POSTGRES_PORT}/${POSTGRES_DB}` pela string explícita já resolvida em `back-end/.env.compose` e `back-end/.env.test`.
- Manter as demais variáveis (`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, etc.) necessárias para a inicialização do container do Postgres.

**Como testar:**
1. Rodar `./reset-containers.sh` e confirmar que `npx prisma migrate reset --force` conecta e executa sem erro.
2. Rodar `./run-tests.sh` e confirmar que `npx prisma migrate deploy` e todos os testes do back-end passam.

---

## Task 3 — Subir migrations e seed automaticamente no `docker-compose.yml`

- [ ] Concluída

**Objetivo:** Fazer com que qualquer pessoa consiga rodar o projeto do zero com um único comando `docker compose up --build` (sem precisar de scripts `.sh`, funcionando em Linux, macOS e Windows).

**Arquivos envolvidos:**
- `docker-compose.yml`
- `reset-containers.sh`
- `docker-compose.dbreset.yml` (avaliar simplificação ou remoção caso deixe de ser necessário)

**O que fazer:**
- Adicionar um serviço de inicialização (ex.: `migrate`, com `restart: "no"`, target `builder` ou runtime com Prisma CLI) no `docker-compose.yml` que depende do `postgres` saudável (`condition: service_healthy`) e executa `npx prisma migrate deploy` seguido do seed idempotente.
- Configurar o serviço `node` para depender de `migrate` com `condition: service_completed_successfully`.
- No `reset-containers.sh`, remover `--rmi all` do `docker compose down` para não apagar todas as imagens locais e evitar rebuilds/downloads desnecessários a cada reset.

**Como testar:**
1. Limpar ambiente e volumes: `docker compose down -v`.
2. Subir apenas com `docker compose up -d --build` (sem rodar `reset-containers.sh`).
3. Verificar logs do serviço de migration/seed e do `node`.
4. Acessar `http://localhost:8080` e fazer login com `user@test.com` / `qwerasdf`.
5. Reiniciar os containers (`docker compose restart` ou `docker compose down && docker compose up -d`) e confirmar que os dados persistem e o startup continua passando sem erros.

---

## Task 4 — Corrigir `REACT_APP_API_BASE_URL` no build Docker do front-end

- [ ] Concluída

**Objetivo:** Garantir que o build Docker do front-end use a URL correta da API (via proxy `/api` do Nginx) em vez de vazar `front-end/.env.local` (`http://localhost:5000`).

**Arquivos envolvidos:**
- `front-end/Dockerfile`
- `front-end/.dockerignore`
- `docker-compose.yml`

**O que fazer:**
- Adicionar `.env`, `.env.local`, `.env.compose` e `.env.test` ao `front-end/.dockerignore` para impedir que arquivos locais sobrescrevam o build do Create React App.
- Definir `ARG REACT_APP_API_BASE_URL=/api` e `ENV REACT_APP_API_BASE_URL=$REACT_APP_API_BASE_URL` antes de `npm run build` no `front-end/Dockerfile`.
- (Opcional) Expor o build arg no `docker-compose.yml` para permitir customização fácil.

**Como testar:**
1. Reconstruir o front-end com `docker compose up -d --build`.
2. Abrir `http://localhost:8080` no navegador (com o DevTools -> aba Network).
3. Fazer login com `user@test.com` / `qwerasdf` e confirmar que as requisições vão para `http://localhost:8080/api/...` (e não para `http://localhost:5000/...`).
4. Confirmar que o fluxo local (`npm start` dentro de `front-end/`) continua usando `front-end/.env.local` normalmente.

---

## Task 5 — Unificar `react` e `nginx` em uma única imagem multi-stage

- [ ] Concluída

**Objetivo:** Remover o container ocioso `react` (`tail -f /dev/null`) e o volume nomeado `react-volume` (que retém builds antigos no Docker mesmo após `--build`).

**Arquivos envolvidos:**
- `front-end/Dockerfile`
- `nginx/nginx.conf` (e `nginx/Dockerfile`, avaliar impacto)
- `docker-compose.yml`
- Verificar compatibilidade com `k8s/` (`k8s/frontend.yaml`, `k8s/update-images.sh`) e `.github/workflows/cd.yml`

**O que fazer:**
- Transformar o stage final do `front-end/Dockerfile` (ou criar um Dockerfile dedicado para Compose mantendo compatibilidade com K8s/CD) em `FROM nginx:mainline-alpine`, copiando `/app/build` para `/var/www/html` e a configuração do Nginx para `/etc/nginx/conf.d/default.conf`.
- Substituir os serviços `react` e `nginx` no `docker-compose.yml` por um único serviço `frontend` (ou `nginx`) na porta `8080:80` e remover `react-volume`.

**Como testar:**
1. Rodar `docker compose down -v && docker compose up -d --build`.
2. Confirmar que `docker compose ps` não tem container rodando `tail -f /dev/null` e que o front-end responde em `http://localhost:8080`.
3. Fazer uma pequena alteração visual temporária no front-end, rodar apenas `docker compose up -d --build` (sem `-v`) e confirmar que a alteração aparece imediatamente no navegador (sem ficar presa em cache de volume). Reverter a alteração temporária em seguida.
4. Testar rotas SPA (ex.: recarregar uma subrota diretamente no navegador) e chamadas `/api/...` para garantir que o `try_files` e o proxy reverso do Nginx continuam funcionando.

---

## Task 6 — Isolar os testes em container para não derrubar a aplicação principal

- [ ] Concluída

**Objetivo:** Permitir rodar `./run-tests.sh` sem precisar parar a aplicação em desenvolvimento e remover alertas de sintaxe obsoleta.

**Arquivos envolvidos:**
- `docker-compose-test.yml`
- `run-tests.sh`
- `.github/workflows/PullRequest.yml` (verificar se depende da porta `5433` no host)

**O que fazer:**
- Remover a linha obsoleta `version: "3.9"` do `docker-compose-test.yml`.
- Alterar a porta exposta no host do `postgres-test` (ex.: `5434:5432`) ou removê-la caso o CI também rode os testes dentro do container — ajustando `.github/workflows/PullRequest.yml` caso mude a porta esperada no host.
- Remover `docker compose down` do início de `run-tests.sh` (pois não haverá mais conflito de porta com `coin_manager_db`).

**Como testar:**
1. Subir a aplicação principal com `docker compose up -d`.
2. Com a aplicação principal ainda rodando, executar `./run-tests.sh`.
3. Confirmar que todos os testes passam, que nenhum warning de `version` obsoleta aparece e que a aplicação principal em `http://localhost:8080` continua de pé e intacta após o fim dos testes.

---

## Task 7 — Parametrizar portas no `docker-compose.yml`

- [ ] Concluída

**Objetivo:** Evitar bloqueios para quem já tem serviços rodando nas portas `8080`, `5000` ou `5433` na máquina local.

**Arquivos envolvidos:**
- `docker-compose.yml`

**O que fazer:**
- Substituir portas fixas por variáveis com fallback:
  - Front-end/Nginx: `${APP_PORT:-8080}:80`
  - Back-end: `${API_PORT:-5000}:5000`
  - Postgres: `${DB_PORT:-5433}:5432`

**Como testar:**
1. Rodar `docker compose up -d` sem variáveis extras e confirmar que as portas padrão (`8080`, `5000`, `5433`) continuam funcionando.
2. Rodar `docker compose down && APP_PORT=8081 API_PORT=5001 DB_PORT=5435 docker compose up -d` e confirmar que a aplicação responde em `http://localhost:8081` e `http://localhost:5001/health`.
3. Voltar ao padrão (`docker compose down && docker compose up -d`).

---

## Task 8 — Padronizar versões de Node e lockfiles para desenvolvimento local

- [ ] Concluída

**Objetivo:** Tornar previsível e reproduzível rodar `back-end` e `front-end` fora do Docker e acelerar builds dentro do Docker.

**Arquivos envolvidos:**
- `back-end/.gitignore`, `front-end/.gitignore`
- `back-end/package.json`, `front-end/package.json`
- `back-end/.nvmrc`, `front-end/.nvmrc`
- `back-end/Dockerfile`, `front-end/Dockerfile`

**O que fazer:**
- Remover `package-lock.json` do `.gitignore` em `back-end/` e `front-end/` e garantir que os lockfiles atualizados estejam versionados no Git.
- Adicionar `.nvmrc` e campo `engines.node` no `back-end` (Node 20) e no `front-end` (Node 16, alinhado ao Dockerfile atual).
- Trocar `npm install` por `npm ci` (e `npm ci --omit=dev` no stage `prod-deps`) nos Dockerfiles onde o lockfile existir.

**Como testar:**
1. Confirmar com `git status` que os `package-lock.json` estão rastreados.
2. Reconstruir as imagens sem cache (`docker compose build --no-cache`) e confirmar que ambos os builds passam com `npm ci`.
3. Subir a stack e rodar `./run-tests.sh` para garantir que nada quebrou.

---

## Task 9 — Limpar arquivos e dependências órfãs que geram confusão

- [ ] Concluída

**Objetivo:** Remover artefatos não utilizados que fazem alguém novo pensar que o projeto exige serviços extras (como Redis) ou sujam o repositório.

**Arquivos envolvidos:**
- `.gitignore` (novo, na raiz)
- `.DS_Store` (remover do Git)
- `front-end/dump.rdb` (remover do Git)
- `back-end/src/config/redis.ts` e dependência `redis` em `back-end/package.json` (confirmar antes que nenhum código ou teste utiliza Redis)

**O que fazer:**
- Criar um `.gitignore` na raiz ignorando `.DS_Store`, `*.rdb`, logs e arquivos temporários comuns.
- Remover `.DS_Store` e `front-end/dump.rdb` do repositório.
- Remover `back-end/src/config/redis.ts` e desinstalar o pacote `redis` de `back-end/package.json` (atualizando o lockfile), caso confirmado que não é usado.

**Como testar:**
1. Buscar referências a `redis` em todo o projeto para confirmar ausência de uso.
2. Rodar lint (`npm run lint` no `back-end`), build (`docker compose up -d --build`) e testes (`./run-tests.sh`) confirmando que tudo passa sem erros.

---

## Task 10 — Reestruturar a documentação (`README.md` raiz e dos subprojetos)

- [ ] Concluída

**Objetivo:** Permitir que uma pessoa que nunca viu o projeto entenda pré-requisitos, rode a aplicação em menos de 1 minuto e saiba onde encontrar cada recurso.

**Arquivos envolvidos:**
- `README.md`
- `back-end/README.md`
- `front-end/README.md`

**O que fazer:**
- No `README.md` raiz:
  - Colocar **Pré-requisitos** (Docker e Docker Compose v2) e **Quick Start** (1 comando: `docker compose up -d --build`) no topo, deixando claro que **não precisa copiar `.env`** para rodar via Docker.
  - Listar todas as URLs úteis: App (`http://localhost:8080`), Healthcheck (`http://localhost:8080/api/health` / `http://localhost:5000/health`) e Swagger (`http://localhost:5000/docs`).
  - Documentar as credenciais de teste (`user@test.com` / `qwerasdf`), as portas padrão e como alterá-las (`APP_PORT`, `API_PORT`, `DB_PORT`).
  - Separar claramente a seção **Desenvolvimento Local (sem Docker para Node/React)** com as versões de Node, migrations e seed.
  - Informar que `MAIL_*` e `FRONTEND_URL` são opcionais (necessárias apenas para o envio de e-mail de recuperação de senha).
- No `front-end/README.md`:
  - Corrigir textos herdados incorretos (`"Back-end for coin manager"`, `"driven.t-back"`) e alinhar instruções com a versão do Node e `.env`.
- No `back-end/README.md`:
  - Atualizar `docker-compose` para `docker compose` e incluir os passos de `npx prisma generate`, `npm run dev:migration:run` e `npm run dev:seed` no guia de desenvolvimento local.

**Como testar:**
1. Seguir literalmente, passo a passo, o **Quick Start** do `README.md` em um ambiente limpo (`docker compose down -v`) sem usar nenhum conhecimento prévio fora do documento.
2. Testar todas as URLs documentadas (App, Healthcheck, Swagger) e confirmar que todas respondem corretamente.

---

## Task 11 (Opcional) — Adicionar `Makefile` com atalhos na raiz

- [ ] Concluída

**Objetivo:** Oferecer comandos curtos e padronizados para operações frequentes (`make up`, `make down`, `make reset`, `make test`, `make logs`, `make help`).

**Arquivos envolvidos:**
- `Makefile` (novo)
- `README.md` (mencionar os atalhos)

**O que fazer:**
- Criar `Makefile` na raiz com targets claros (`help`, `up`, `down`, `reset`, `test`, `logs`) chamando os comandos oficiais de `docker compose`.

**Como testar:**
1. Executar `make help`, `make up`, `make logs`, `make test`, `make reset` e `make down`, validando que cada target executa corretamente e exibe feedback claro.
