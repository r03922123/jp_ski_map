# Spec: repo-structure v2 (three agents, one set of rules)

> Status: current. Replaces v1 (the Google-style layout, [in git history](https://github.com/r03922123/jp_ski_map/blob/f2d6a83/docs/specs/SPEC-repo-structure.md)).
> Changes no runtime behaviour, URL, API contract or Vercel path.

## Objective

Claude Code, Gemini CLI and Antigravity load the same current rules, skills and token guard, and find the files for
a task with little reading.

## Measured problems (2026-12-23, commit f2d6a83)

| # | Problem | Evidence |
|---|---|---|
| 1 | Claude Code loaded none of the four subproject `AGENTS.md` files | `InstructionsLoaded` hook log after reading a file in each subproject: only the root file |
| 2 | Antigravity loads no rules from folders below the opened one, and nothing at the root pointed to them | [Its docs](https://antigravity.google/docs/customization-discovery); a marker test showed only the root file |
| 3 | A clean checkout gave Gemini CLI and Antigravity no project skills; the owner's checkout had stale, ignored copies | `gemini skills list`; the `deploy` copy differed in 26 lines |
| 4 | Gemini CLI found no rules: it looks for `GEMINI.md` | [Its docs](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/gemini-md.md) and the file list |
| 5 | The MCP-token guard ran only in Claude Code | `.claude/settings.json` was the only hook configuration in the repo |
| 6 | Finished plans and specs of finished or removed work sat beside current specs, with no status | Listed under "Removed" |

## Structure

```text
AGENTS.md                 the root rules (real file)
CLAUDE.md                 one line, @AGENTS.md: a root CLAUDE.md is what every Claude Code version reads
<subproject>/AGENTS.md    rules for apps/web, services, ml, pipeline; each has its own one-line CLAUDE.md
.claude/skills/           the skills (real files)
.agents/skills            symlink to .claude/skills, for Gemini CLI and Antigravity
.claude/hooks/            the token guard; one script reads all three tools' hook formats
.claude/settings.json     Claude Code hooks
.gemini/settings.json     Gemini CLI: AGENTS.md as the context file, and the hook
.agents/hooks.json        Antigravity hook
docs/specs/               one spec per module, each with a status
docs/adr/                 decisions; docs/experiments, docs/review and docs/ux hold dated evidence
tasks/todo.md             open limitations and release notes
```

Antigravity can't load a subproject's rules by itself, so the root table names each file and says to read it first.

**Spec status** is one of `current` (describes shipped behaviour), `in progress`,
`paused` (partly built, no work planned), or `record` (a finished study).

## Removed

Text stays at commit f2d6a83.

| File | Why it can go |
|---|---|
| `SPEC-crowd-level.md` | The feature is gone; [ADR-0011](../adr/0011-remove-crowd-estimate.md) holds the decision |
| `SPEC-refactor.md`, `SPEC-refactoring.md`, `plan-refactoring.md` | Finished refactors with no lasting contract |
| `plan.md`, `plan-hero-avatar.md` | Finished plans; the module specs hold the result |
| The V1 half of [SPEC-hero-avatar.md](SPEC-hero-avatar.md) | Describes a removed Gemini image endpoint |
| `2026-12-06-endpoint-selection-plan.md` | A finished plan that nothing links to |
| `bus-stop-locations.md` | Its outcome is in [SPEC-bus-schedules.md](SPEC-bus-schedules.md) |

## Rejected

- **Change nothing.** Problems 1 to 5 mean two of the three tools work without the safety rules.
- **Move code folders** (for example one `packages/` tree). No measured problem points at them, and Vercel, CI and
  about 100 code comments name the current paths.
- **A copy of the rules per tool.** Copies drift: problem 3 is that failure.

## Limits

Gemini CLI's model calls were refused for the owner's account (docs/harness.md), so its root rules, hook and skills
are checked from its debug log and `gemini skills list`; loading a subproject's rules follows its docs, untested.

## Pass or fail

1. In a clean checkout every tool loads the root rules and lists the three skills, reaches each subproject's rules
   (Claude Code and Gemini CLI by loading them, Antigravity through the root table), and has the guard configured.
2. `scripts/check_docs.py` fails when an adapter, a status or a doc named in code or rules is missing, or the rules files
   outgrow their limits. `scripts/test_check_docs.py` has a failing case for each.
3. Navigation is no worse: 10 questions from merged PRs, asked of fresh agents that can only read, glob and grep.
   Baseline: mean file recall 0.86, right command 7 of 10. Fail if mean recall drops by more than 0.10 or the
   command count drops by more than 1. With n = 10 only large effects are visible.
4. All CI jobs and the web build pass.

## Result (2026-12-23)

- **Loading.** In a clean clone Antigravity listed the three skills, reached `ml/AGENTS.md` through the root table and
  was denied a `cat` of the secret file's name. Claude Code's log shows all four subproject files loading. Gemini CLI
  loaded the root rules, the hook and the three skills once the folder was trusted.
- **Navigation passes, and is not better.** Mean recall 0.943 to 0.875 (paired difference -0.068, standard error 0.042,
  n = 10 questions, 3 rounds each side; the 2 answers of the first round that failed to parse were asked again).
  Right command 0.83 to 0.87 (+0.03, SE 0.08). Tokens per question 119,900 to 111,400 (-8,500, SE 2,500).
