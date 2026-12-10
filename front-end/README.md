# coin-manager-front-end

Front-end application for Coin Manager, a personal finance management app.

## About

Coin Manager is a personal finance management app that provides a simple way to streamline your finances, tracking your income, expenses, debts, and credits.

## Prerequisites

- **Node.js 16** (see [.nvmrc](.nvmrc))

> The repository includes a `.npmrc` with `legacy-peer-deps=true` so dependencies install cleanly.

## How to Run for Local Development

1. Make sure the back-end API is running at `http://localhost:5000` (see [../back-end/README.md](../back-end/README.md)).
2. Install dependencies:

```bash
cd front-end
npm ci
```

3. Start the development server:

```bash
npm start
```

By default, local development uses `.env.local` (`REACT_APP_API_BASE_URL=http://localhost:5000`). If you want to customize it, copy `.env.example` to `.env` (or edit `.env.local`).

## Building for Production

```bash
npm run build
```

## Environment Variables (Local vs. Docker)

Every environment variable exposed to the browser in Create React App must start with the `REACT_APP_` prefix:

- **Docker Compose (`front-end/Dockerfile`):** `.env*` files are excluded via `.dockerignore`. The API base URL is passed at build time via `ARG REACT_APP_API_BASE_URL` (default: `/api`, served through the Nginx reverse proxy).
- **Local Development (`npm start`):** loads `.env.local` (`REACT_APP_API_BASE_URL=http://localhost:5000`).

When adding a new `REACT_APP_*` variable:
- Document it in `.env.example`.
- Add it to `.env.local` if needed for local development.
- Expose it as a build `ARG`/`ENV` in `front-end/Dockerfile` and `docker-compose.yml` if needed in Docker builds.
