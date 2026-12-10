# coin-manager-back

Back-end API for Coin Manager, a personal finance management app.

## About

Coin Manager is a personal finance management app that provides a simple way to streamline your finances, tracking your income, expenses, debts, and credits.

## Class Diagram

```mermaid
classDiagram
    class User {
        +id: Int
        +username: String
        +password: String
        +email: String
        +createdAt: DateTime
        +sessions: Session[]
        +transactions: Transaction[]
        +userDebts: UserDebt[]
        +userCredits: UserCredit[]
    }

    class Session {
        +id: Int
        +userId: Int
        +token: String
        +createdAt: DateTime
    }

    class Transaction {
        +id: Int
        +userId: Int
        +description: String
        +amount: Float
        +date: DateTime
        +category: String
    }

    class UserDebt {
        +id: Int
        +userId: Int
        +creditor: String
        +amount: Float
        +createdAt: DateTime
        +payDate: DateTime
    }

    class UserCredit {
        +id: Int
        +userId: Int
        +debtor: String
        +amount: Float
        +createdAt: DateTime
        +payDate: DateTime
    }

    User "1" --o "1..*" Session : has
    User "1" --o "1..*" Transaction : has
    User "1" --o "1..*" UserDebt : has
    User "1" --o "1..*" UserCredit : has
```

## Prerequisites

- **Node.js 20** (see [.nvmrc](.nvmrc))
- **Docker Compose v2** (`docker compose`) for PostgreSQL

## How to Run for Local Development

1. Start PostgreSQL from the repository root:

```bash
docker compose up -d postgres
```

2. Install dependencies, generate the Prisma client, run migrations, and seed the database:

```bash
cd back-end
npm ci
npx prisma generate
npm run dev:migration:run
npm run dev:seed
```

3. Start the development server:

```bash
npm run dev
```

Useful local endpoints:
- Healthcheck: `http://localhost:5000/health`
- Swagger API Docs: `http://localhost:5000/docs`

> **Note:** `MAIL_*` and `FRONTEND_URL` variables in `.env.local` / `.env.compose` are optional and only needed for sending password-reset emails via SMTP.

## How to Run Tests

From the repository root, run the automated test suite in an isolated container stack (does not affect the running app):

```bash
./run-tests.sh
```

Or directly via Docker Compose:

```bash
docker compose -f docker-compose-test.yml up --build --exit-code-from node-test
docker compose -f docker-compose-test.yml down -v
```

## Building and Starting for Production

```bash
cd back-end
npm run build
npm start
```

## Running Migrations and Seed Commands

Make sure PostgreSQL is running first (`docker compose up -d postgres`):

- `npm run dev:migration:run` — apply migrations using `.env.local`.
- `npm run compose:migration:run` — apply migrations using `.env.compose`.
- `npm run test:migration:run` — apply migrations using `.env.test`.
- `npm run dev:migration:generate -- --name ATOMIC_OPERATION_NAME` — generate and apply a new migration locally.
- `npm run dev:seed` — run the idempotent seed script using `.env.local`.
- `npm run compose:seed` — run the idempotent seed script using `.env.compose`.
