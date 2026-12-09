# Project Development Rules

## 1. Development Workflow

Every task MUST follow this workflow:

1. **Understand** — Inspect the existing architecture and project structure.
2. **Inspect** — Review project configuration, framework version, scripts, and dependencies.
3. **Discover** — Identify existing implementations, patterns, and available generators.
4. **Plan** — Define the smallest implementation that satisfies the requirements.
5. **Test** — Define or update tests before implementation whenever practical.
6. **Scaffold** — Use official framework generators for new framework-managed artifacts.
7. **Inspect Generated Code** — Review the files created by generators before modifying them.
8. **Implement** — Make the smallest changes necessary to satisfy the requirements.
9. **Verify** — Run relevant tests and project validation commands.
10. **Fix** — Resolve failures before proceeding.
11. **Report** — Summarize the changes and verification results.

Do not skip workflow steps unless they are clearly irrelevant to the task.

## 2. Framework CLI First

When creating a new project, module, component, service, controller, migration, resource, or other framework-managed artifact:

1. Identify the framework and its version.
2. Identify the appropriate official CLI command or generator.
3. Use the official generator to create the artifact.
4. Inspect the generated files.
5. Modify the generated files only when necessary.
6. If the CLI cannot generate the required structure, explain why before creating it manually.

Never manually recreate framework boilerplate when an official generator can produce it.

Before manually creating a framework-managed artifact, verify that no appropriate official generator exists.

### Examples

- NestJS — `nest generate`
- Angular — `ng generate`
- Laravel — `php artisan make:*`
- Rails — `bin/rails generate`
- Django — `django-admin startproject` / `manage.py`
- Spring Boot — Spring Initializr or official project tooling
- Prisma — Prisma CLI commands for schema, client, and migrations
- React/Vite — Official project scaffolding commands

These examples are not exhaustive. Apply the same principle to other frameworks and tools.

## 3. Tool Priority

Prefer tools and commands in the following order:

1. Project-specific scripts and commands.
2. Official framework CLI and generators.
3. Package manager CLI.
4. Framework APIs and existing abstractions.
5. Manual file creation.

Do not bypass existing project tooling or framework generators without a valid reason.

## 4. Testing Rules

- Write tests before implementation whenever practical.
- Implement one test case or behavior at a time.
- Make the smallest implementation necessary to satisfy the test.
- Run the relevant test after each implementation.
- Fix failures before proceeding to the next behavior.
- Avoid implementing unrelated functionality.

## 5. Existing Code and Architecture

Before creating or modifying code:

- Search for existing implementations.
- Search for equivalent patterns and functionality.
- Reuse existing abstractions when appropriate.
- Follow established project conventions.
- Refer to canonical project examples.
- Avoid unnecessary duplication.

Do not introduce a new architectural pattern when an existing project pattern already solves the problem.

## 6. Implementation Scope

- Keep changes focused on the requested task.
- Avoid unrelated refactoring.
- Do not introduce unnecessary dependencies.
- Do not over-engineer solutions.
- Preserve existing architectural conventions unless a change is explicitly required.

## 7. Validation and Reporting

Before completing a task:

- Run the relevant tests.
- Run applicable linting, type-checking, or build commands.
- Verify that generated artifacts follow framework conventions.
- Confirm that changes do not introduce unrelated modifications.

When reporting completion, summarize:

- What was implemented.
- Which files or artifacts were created or modified.
- Which tests and validation commands were executed.
- Any failures, limitations, or unresolved issues.