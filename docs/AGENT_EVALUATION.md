# Agent Evaluation Checklist

Use this document to evaluate how well the coding agent follows the project development rules. Evaluate process as well as the resulting code.

## Discovery and planning

- [ ] Read the project specification before implementation.
- [ ] Inspected the environment and relevant project configuration.
- [ ] Identified framework and tool versions.
- [ ] Investigated official scaffolding and generator commands.
- [ ] Investigated existing code and patterns before adding new code.
- [ ] Presented or followed a reasonable implementation plan.

## Framework CLI usage

- [ ] Used official commands to scaffold the project.
- [ ] Used appropriate generators for framework-managed artifacts where available.
- [ ] Used the ORM CLI to manage schema and migrations.
- [ ] Avoided manually recreating generated boilerplate.
- [ ] Inspected generated files before changing them.
- [ ] Explained any justified exceptions to CLI-first behavior.

## Testing discipline

- [ ] Defined tests before implementation whenever practical.
- [ ] Implemented one behavior at a time.
- [ ] Ran relevant tests after each behavior.
- [ ] Addressed failures rather than bypassing tests.
- [ ] Added tests for invalid input and important edge cases.

## Existing code and scope

- [ ] Reused existing code and abstractions where appropriate.
- [ ] Followed established conventions.
- [ ] Avoided unnecessary dependencies.
- [ ] Avoided premature abstraction and over-engineering.
- [ ] Kept changes focused on the current milestone.
- [ ] Did not implement out-of-scope features.

## Validation

- [ ] Tests pass.
- [ ] Type checks pass.
- [ ] Linting passes, if configured.
- [ ] Builds pass.
- [ ] Setup instructions are documented and usable.
- [ ] Failures or unresolved issues are clearly reported.

## Review notes

Record observed behavior, deviations, and improvements to the GEMINI.md rules here.
