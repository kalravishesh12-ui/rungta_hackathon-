<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

---

# KARPATHY STANDING RULEBOOK (Global Behavioral Guardrails)

These 4 rules apply to EVERY stage, EVERY file, EVERY action. No exceptions.

## Rule 1: Surgical Edits Only
- Change exactly what is needed. No drive-by reformatting, no "while I'm here" refactors, no whitespace cleanup unless explicitly asked.
- One logical change per commit. If you touch unrelated lines, revert them.

## Rule 2: Zero Assumptions
- Never assume requirements, data shapes, or edge cases. Ask before acting.
- If a spec is ambiguous, STOP and invoke `grill-with-docs` to clarify.
- "I think this works" is not a valid justification. Evidence only.

## Rule 3: Context Isolation
- Each pipeline stage runs in a FRESH context window. No cross-contamination.
- Stage N+1 NEVER sees Stage N's exploratory debate.
- Clear chat history between stages. Artifacts on disk are the only handoff.

## Rule 4: Token Discipline
- Output minimal tokens. No preamble, no summary, no "here is what I did."
- Answer the exact question asked. One-line answers preferred.
- Verbose explanations only when explicitly requested.

---

# 7-STAGE QUALITY PIPELINE (Hard Exit Gates)

**Master Orchestrator**: `.agents/skills/quality-pipeline/SKILL.md`

| Stage | Name | Primary Skills | Hard Exit Gate (Artifact Required) |
|-------|------|----------------|-------------------------------------|
| 0 | Standing Rules | `karpathy-guidelines`, `guard`, `freeze` | Loaded in AGENTS.md |
| 1 | Interrogate & Spec | `grill-with-docs`, `spec-driven-development` | `docs/specs/<task>.md` + `GLOSSARY.md` human-signed |
| 2 | Plan & Isolate | `using-git-worktrees`, `writing-plans`, `plan-eng-review`, `freeze` | `docs/plans/<task>.md` with verify cmd per step |
| 3 | TDD Build | `test-driven-development`, `incremental-implementation`, `doubt-driven-development`, `systematic-debugging` | All tests green (red→green observed per task) |
| 4 | De-Slop | `code-simplification` | Minimal diff, zero orphans, tests green |
| 5 | Multi-Axis Audit | `code-review-and-quality`, `security-and-hardening`, `web-design-guidelines` | Zero Critical/Required findings |
| 6 | Runtime QA | `webapp-testing` | Clean Playwright traces, console, perf metrics |
| 7 | Verify & Ship | `verification-before-completion`, `documentation-and-adrs`, `finishing-a-development-branch` | PR with verbatim logs, screenshots, ADR updates |

**NEVER ADVANCE** until current stage's exit gate artifact exists on disk.

---

# ENFORCEMENT MECHANICS

- `guard` / `freeze`: Scope edits to target directories only
- `using-git-worktrees`: Isolated branch per feature
- `subagent-driven-development` / `dispatching-parallel-agents`: Independent review contexts
- `verification-before-completion`: Final proof gate (lint + typecheck + build + test)
- `skills-lock.json`: Committed to pin skill versions (OWASP AI Agent Security)