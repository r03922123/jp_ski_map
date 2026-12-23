#!/usr/bin/env python3
"""Keep the docs a true map for agents (stdlib only; CI job `docs`).

    python3 scripts/check_docs.py

Fails when:
1. a relative markdown link points nowhere (fenced and inline code are skipped);
2. a SPEC, an AGENTS.md, docs/ARCHITECTURE.md or docs/ml-tour.md names a repo path, in backticks, that doesn't exist, unless the
   path is gitignored or docs/doc-check-allow.txt lists it with a reason (planned or generated);
3. a rules file (AGENTS.md) outgrows its limits: it is a map, not a manual;
4. Claude Code, Gemini CLI or Antigravity would miss a rules file, the skills or the MCP-token guard
   (SPEC-repo-structure);
5. a SPEC has no status, or code names a docs/ or tasks/ page that doesn't exist.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAX_LINES = 40
MAX_BYTES = 6000  # long lines would slip past a line limit
# settings file -> hook event, tools its matcher must name, how the command must end
GUARDS = {
    ".claude/settings.json": ("PreToolUse", {"Bash", "Read", "Grep"}, "guard_mcp_token.py"),
    ".gemini/settings.json": (
        "BeforeTool",
        {"run_shell_command", "read_file", "read_many_files", "grep_search"},
        "guard_mcp_token.py gemini",
    ),
    ".agents/hooks.json": (
        "PreToolUse",
        {"run_command", "read_file", "grep_search"},
        "guard_mcp_token.py antigravity",
    ),
}
STATUS_RE = re.compile(r"Status: (current|in progress|paused|record)\b")
PAGE_IN_RULES_RE = re.compile(r"`((?:(?:docs|tasks)/[^`\s]*)|[^`\s]*AGENTS\.md)`")
DOC_IN_CODE_RE = re.compile(r"(?<![\w/.-])((?:docs|tasks)/[\w./-]+\.md)\b")
ALLOW_FILE = ROOT / "docs" / "doc-check-allow.txt"
PATH_RE = re.compile(r"`((?:apps|services|ml|pipeline|scripts|data|infra)/[A-Za-z0-9_./-]+)`")
LINK_RE = re.compile(r"\]\(([^)#\s]+)(?:#[^)]*)?\)")
FENCE_RE = re.compile(r"^(```|~~~).*?^\1", re.S | re.M)
INLINE_RE = re.compile(r"`[^`\n]*`")


def _git(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True)


def broken_links() -> list[str]:
    bad = []
    for name in _git("ls-files", "*.md").stdout.split():
        md = ROOT / name
        text = INLINE_RE.sub("", FENCE_RE.sub("", md.read_text(errors="ignore")))
        for m in LINK_RE.finditer(text):
            target = m.group(1)
            if not re.match(r"^[a-z]+:", target) and not (md.parent / target).exists():
                bad.append(f"{name}: broken link -> {target}")
    return bad


def _ignored(path: str) -> bool:
    p = path.rstrip("/")
    return any(_git("check-ignore", "-q", q).returncode == 0 for q in (p, f"{p}/x"))


def _allowed() -> dict[str, str]:
    allow = {}
    for line in ALLOW_FILE.read_text().splitlines() if ALLOW_FILE.exists() else []:
        if line.strip() and not line.startswith("#"):
            path, _, reason = line.partition(" ")
            if not reason.strip():
                raise SystemExit(f"{ALLOW_FILE.name}: '{path}' needs a reason")
            allow[path] = reason.strip()
    return allow


def missing_paths() -> list[str]:
    allow, used, bad = _allowed(), set(), []
    for doc in (
        sorted((ROOT / "docs" / "specs").glob("SPEC*.md"))
        + [ROOT / "docs" / f for f in ("ARCHITECTURE.md", "ml-tour.md")]
        + rules_files()
    ):
        for p in sorted(set(PATH_RE.findall(doc.read_text()))):
            if any(c in p for c in "*<{"):
                continue
            if p in allow:
                used.add(p)
            elif not (ROOT / p.rstrip("/")).exists() and not _ignored(p):
                bad.append(
                    f"{doc.name}: `{p}` does not exist (fix it, or list it in {ALLOW_FILE.name})"
                )
    for p in allow:
        if p not in used or (ROOT / p.rstrip("/")).exists():
            bad.append(f"{ALLOW_FILE.name}: `{p}` exists now or is no longer named; drop the line")
    return bad


def rules_files() -> list[Path]:
    names = _git("ls-files", "-co", "--exclude-standard", "AGENTS.md", "*/AGENTS.md").stdout.split()
    return [ROOT / n for n in names if (ROOT / n).exists()]


def rules_problems() -> list[str]:
    bad = []
    root_rules = ROOT / "AGENTS.md"
    if not root_rules.is_file() or root_rules.is_symlink():
        return ["AGENTS.md must be a real file: it is the one copy every tool reads"]
    root_text = root_rules.read_text()
    for f in rules_files():
        name, text = f.relative_to(ROOT).as_posix(), f.read_text()
        lines, size = len(text.splitlines()), len(text.encode())
        if lines > MAX_LINES or size > MAX_BYTES:
            bad.append(
                f"{name} has {lines} lines and {size} bytes (max {MAX_LINES} and {MAX_BYTES}): "
                "move detail into a SPEC, doc or skill"
            )
        claude = f.with_name("CLAUDE.md")
        if not claude.is_file() or claude.read_text().strip() != "@AGENTS.md":
            bad.append(f"{name}: needs a CLAUDE.md beside it holding only @AGENTS.md")
        if f != root_rules and f"`{name}`" not in root_text:
            bad.append(f"AGENTS.md must name `{name}`: Antigravity doesn't load it by itself")
    return bad


def _json(name: str) -> dict:
    try:
        return json.loads((ROOT / name).read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def adapter_problems() -> list[str]:
    bad = []
    names = _json(".gemini/settings.json").get("context", {}).get("fileName", [])
    if "AGENTS.md" not in names:
        bad.append(".gemini/settings.json: context.fileName must list AGENTS.md (Gemini CLI)")
    if (ROOT / ".agents/skills").resolve() != (ROOT / ".claude/skills").resolve():
        bad.append(".agents/skills must be a symlink to ../.claude/skills, not a copy")
    for name, (event, tools, command) in GUARDS.items():
        found = any(
            tools <= set(group.get("matcher", "").split("|"))
            and any(
                re.sub(r'["\']', "", h.get("command", "")).endswith(command)
                for h in group.get("hooks", [])
            )
            for config in _json(name).values()
            if isinstance(config, dict)
            for group in config.get(event, [])
        )
        if not found:
            bad.append(
                f"{name}: the guard needs a {event} hook on {sorted(tools)} running {command}"
            )
    return bad


def specs_without_status() -> list[str]:
    return [
        f"{f.name}: say `Status: current`, `in progress`, `paused` or `record` in the first 12 lines"
        for f in sorted((ROOT / "docs" / "specs").glob("SPEC*.md"))
        if not STATUS_RE.search("\n".join(f.read_text().splitlines()[:12]))
    ]


def missing_pages_in_rules() -> list[str]:
    return [
        f"{f.relative_to(ROOT).as_posix()}: `{page}` does not exist"
        for f in rules_files()
        for page in PAGE_IN_RULES_RE.findall(f.read_text())
        if "*" not in page and not (ROOT / page).exists()
    ]


def missing_docs_in_code() -> list[str]:
    out = _git(
        "grep", "-InE", r"(docs|tasks)/.*\.md", "--", ".", ":!*.md", ":!scripts/test_check_docs.py"
    )
    bad = []
    for line in out.stdout.splitlines():
        where, number, text = line.split(":", 2)
        for doc in DOC_IN_CODE_RE.findall(text):
            if not (ROOT / doc).exists():
                bad.append(f"{where}:{number}: `{doc}` does not exist")
    return bad


def main() -> int:
    problems = (
        broken_links()
        + missing_paths()
        + rules_problems()
        + adapter_problems()
        + specs_without_status()
        + missing_pages_in_rules()
        + missing_docs_in_code()
    )
    print("\n".join(problems + [f"check_docs: {len(problems)} problem(s)"]))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
