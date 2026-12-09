---
name: quality-pipeline
description: Use when starting any non-trivial feature, bugfix, or refactor to enforce the full 7-stage code quality assembly line from spec interrogation to verified PR.
---

# Sequential Code Quality Pipeline

Execute these stages strictly in order. NEVER skip a stage or advance until the current stage's Exit Gate is proven with artifacts or command output.

## Stage 1 (Align): Interrogate & Spec
**Skills**: `grill-with-docs`, `spec-driven-development`
**Action**: Interview the user until zero ambiguities remain. Write `docs/specs/<task>.md`. STOP and wait for user approval.
**Exit Gate**: Human-approved spec file & GLOSSARY.md on disk

## Stage 2 (Plan & Scope): Isolate & Plan
**Skills**: `using-git-worktrees`, `writing-plans`, `plan-eng-review`, `freeze`, `guard`
**Action**: Create isolated branch/worktree. Break approved spec into ~100-line vertical tasks in `docs/plans/<task>.md` with explicit verification commands per step. Scope edits only to target directories.
**Exit Gate**: Task plan written with explicit verify check per step

## Stage 3 (TDD Build): Test-First Incremental Build
**Skills**: `test-driven-development`, `incremental-implementation`, `doubt-driven-development`, `systematic-debugging`, `subagent-driven-development`
**Action**: For each task, follow TDD strictly (write failing test -> verify failure -> minimal surgical code -> verify pass). If bug appears, use systematic-debugging (prove root cause before fixing).
**Exit Gate**: Failing test observed first, followed by green test suite

## Stage 4 (De-Slop): Simplify & Refactor
**Skills**: `code-simplification`, `simplify`
**Action**: Fresh context window focused purely on Git diff against main. Hunt down AI-typical bloat: duplicated helper logic, overly nested conditionals, functions exceeding 30 lines, weak types (any), leftover scaffolding. Refactor cleanly while keeping Stage 3 test suite green.
**Exit Gate**: Minimal diff footprint with zero orphan code & passing tests

## Stage 5 (Multi-Axis Audit): Parallel Multi-Persona Review
**Skills**: `code-review-and-quality`, `security-and-hardening`, `web-design-guidelines` (UI), `api-and-interface-design` (backend)
**Action**: Spawn three independent sub-agents on the diff:
- Sub-Agent A: Correctness, readability & spec compliance (`code-review-and-quality`)
- Sub-Agent B: Auth, secrets, inputs & dependencies (`security-and-hardening`)
- Sub-Agent C: UI accessibility (`web-design-guidelines`) or API contracts (`api-and-interface-design`)
**Exit Gate**: Zero Critical or Required issues across parallel sub-agents (any required fix loops back through Stage 3 regression test)

## Stage 6 (Runtime QA): Browser & Performance Verification
**Skills**: `webapp-testing`, `web-perf`
**Action**: Boot the app and verify real execution via Playwright E2E, checking console logs, network responses, and performance traces. Verify responsive viewports and Core Web Vitals.
**Exit Gate**: Clean Playwright traces, console logs, and performance metrics

## Stage 7 (Verify & Ship): Evidence-Backed Delivery
**Skills**: `verification-before-completion`, `documentation-and-adrs`, `finishing-a-development-branch`
**Action**: Run full build, linter, type-checker, and test suite one final time, capturing verbatim terminal outputs as proof. Update architectural documentation/ADRs if interfaces shifted. Clean up Git worktree. Open PR carrying test logs, before/after screenshots, and architectural trade-off summary.
**Exit Gate**: PR ready for fast human sign-off with verifiable evidence attached