# Coin Manager

Coin Manager is a personal finance management app that provides a simple way to streamline your finances, tracking your income, expenses, debts, and credits.

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) and **Docker Compose v2** (`docker compose`)

## Quick Start (Docker)

No manual `.env` setup is required to run the project with Docker — default configuration, database migrations, and seed data are applied automatically on startup.

```bash
docker compose up -d --build
```

Once the containers are up, access:

| Resource | URL |
| --- | --- |
| **Application (Front-end)** | http://localhost:8080 |
| **API Healthcheck (via Nginx)** | http://localhost:8080/api/health |
| **API Healthcheck (direct)** | http://localhost:5000/health |
| **API Docs (Swagger)** | http://localhost:5000/docs |

### Demo User Credentials

The database is automatically seeded on first start with a test account:

- **Email:** `user@test.com`
- **Password:** `qwerasdf`

## Common Commands

- **Stop the application (preserving database data):**
  ```bash
  docker compose down
  ```
- **Reset the database and restart from scratch:**
  ```bash
  ./reset-containers.sh
  # or on any OS:
  docker compose down -v && docker compose up -d --build
  ```
- **Run automated tests** (runs in an isolated container stack without stopping the main app):
  ```bash
  ./run-tests.sh
  ```

## Ports & Customization

Default host ports used by Docker Compose:

| Variable | Default | Service |
| --- | --- | --- |
| `APP_PORT` | `8080` | Front-end (Nginx + React) |
| `API_PORT` | `5000` | Back-end API (Node.js) |
| `DB_PORT` | `5433` | PostgreSQL database |
| `TEST_DB_PORT` | `5434` | PostgreSQL test database (`docker-compose-test.yml`) |

If any default port is already in use on your machine, override them when starting:

```bash
APP_PORT=8081 API_PORT=5001 DB_PORT=5435 docker compose up -d
```

## Local Development (without Docker for Node/React)

If you prefer to run the back-end and front-end directly on your machine:

### Additional Prerequisites

- **Node.js 20** for `back-end/` (see [back-end/.nvmrc](back-end/.nvmrc))
- **Node.js 16** for `front-end/` (see [front-end/.nvmrc](front-end/.nvmrc))

### 1. Start PostgreSQL

```bash
docker compose up -d postgres
```

### 2. Run the Back-end

```bash
cd back-end
nvm use # optional (uses Node 20)
npm ci
npx prisma generate
npm run dev:migration:run
npm run dev:seed
npm run dev
```

The API will be available at `http://localhost:5000` (Swagger at `http://localhost:5000/docs`).

### 3. Run the Front-end

In another terminal:

```bash
cd front-end
nvm use # optional (uses Node 16)
npm ci
npm start
```

The front-end will use `front-end/.env.local` (`REACT_APP_API_BASE_URL=http://localhost:5000`) and run at `http://localhost:3000`.

## Environment Variables & Optional Configuration

Pre-configured environment files are already included in the repository:

- `back-end/.env.compose` — used by `docker-compose.yml`
- `back-end/.env.local` — used when running the back-end locally (`npm run dev`)
- `back-end/.env.test` — used by `docker-compose-test.yml` / `./run-tests.sh`
- `front-end/.env.local` — used when running the front-end locally (`npm start`)

You only need to create a `.env` file (from `.env.example`) if you want to override local defaults.

> **Optional SMTP variables (`MAIL_*` and `FRONTEND_URL`):** These variables are left empty by default. The application runs normally without them — they are only required if you want to test sending password-reset emails via SMTP.
