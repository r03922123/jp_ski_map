#!/usr/bin/env python3
"""Tests scripts/check_docs.py: a minimal good repo passes, and each break is reported (stdlib only)."""

import json
import subprocess
import tempfile
import unittest
from pathlib import Path

import check_docs

GUARD = "python3 .claude/hooks/guard_mcp_token.py"


def hook(event, matcher, command, **extra):
    groups = [{"matcher": matcher, "hooks": [{"type": "command", "command": command}]}]
    return json.dumps({"hooks": {event: groups}, **extra})


CLAUDE = hook("PreToolUse", "Bash|Read|Grep", GUARD)
CONTEXT = {"context": {"fileName": ["AGENTS.md"]}}
GEMINI = hook(
    "BeforeTool",
    "run_shell_command|read_file|read_many_files|grep_search",
    f"{GUARD} gemini",
    **CONTEXT,
)
AGY = hook("PreToolUse", "run_command|read_file|view_file|grep_search", f"{GUARD} antigravity")


class CheckDocs(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        old = check_docs.ROOT, check_docs.ALLOW_FILE
        self.addCleanup(lambda: vars(check_docs).update(ROOT=old[0], ALLOW_FILE=old[1]))
        check_docs.ROOT = self.root
        check_docs.ALLOW_FILE = self.root / "docs" / "doc-check-allow.txt"
        self.write("AGENTS.md", "Before editing ml/, read `ml/AGENTS.md`.\n")
        self.write("CLAUDE.md", "@AGENTS.md\n")
        self.write("ml/AGENTS.md", "Rules\n")
        self.write("ml/CLAUDE.md", "@AGENTS.md\n")
        self.write("docs/specs/SPEC-a.md", "# A\n\n> Status: current.\n")
        self.write("docs/ARCHITECTURE.md", "")
        self.write("docs/ml-tour.md", "")
        self.write("src/a.py", "# see docs/ml-tour.md\n")
        self.write(".claude/skills/deploy/SKILL.md", "x")
        self.write(".claude/settings.json", CLAUDE)
        self.write(".agents/hooks.json", AGY)
        self.write(".gemini/settings.json", GEMINI)
        (self.root / ".agents/skills").symlink_to("../.claude/skills")
        subprocess.run(["git", "init", "-q"], cwd=self.root, check=True)

    def write(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)

    def problems(self):
        subprocess.run(["git", "add", "-A"], cwd=self.root, check=True)
        return "\n".join(
            check_docs.broken_links()
            + check_docs.missing_paths()
            + check_docs.rules_problems()
            + check_docs.adapter_problems()
            + check_docs.specs_without_status()
            + check_docs.missing_pages_in_rules()
            + check_docs.missing_docs_in_code()
        )

    def test_good_repo_passes(self):
        self.assertEqual(self.problems(), "")

    def test_root_rules_as_symlink(self):
        (self.root / "AGENTS.md").unlink()
        (self.root / "AGENTS.md").symlink_to("CLAUDE.md")
        self.assertIn("must be a real file", self.problems())

    def test_long_line_breaks_the_byte_limit(self):
        self.write("ml/AGENTS.md", "x" * (check_docs.MAX_BYTES + 1))
        self.assertIn("ml/AGENTS.md has 1 lines", self.problems())

    def test_too_many_lines(self):
        self.write("ml/AGENTS.md", "x\n" * (check_docs.MAX_LINES + 1))
        self.assertIn("ml/AGENTS.md has 41 lines", self.problems())

    def test_missing_claude_import(self):
        (self.root / "ml/CLAUDE.md").unlink()
        self.assertIn("ml/AGENTS.md: needs a CLAUDE.md", self.problems())

    def test_root_does_not_name_a_subproject(self):
        self.write("AGENTS.md", "Rules\n")
        self.assertIn("must name `ml/AGENTS.md`", self.problems())

    def test_gemini_context_file(self):
        self.write(".gemini/settings.json", GEMINI.replace("AGENTS.md", "GEMINI.md"))
        self.assertIn("context.fileName", self.problems())

    def test_copied_skills(self):
        (self.root / ".agents/skills").unlink()
        self.write(".agents/skills/deploy/SKILL.md", "x")
        self.assertIn("must be a symlink", self.problems())

    def test_broken_guard(self):
        good = {
            ".claude/settings.json": CLAUDE,
            ".gemini/settings.json": GEMINI,
            ".agents/hooks.json": AGY,
        }
        for name, text in good.items():
            breaks = {
                "gone": "{}",
                "event": text.replace("PreToolUse", "PostToolUse").replace(
                    "BeforeTool", "AfterTool"
                ),
                "matcher": text.replace("Read|", "").replace("read_file|", ""),
                "agent": text.replace(" gemini", "").replace(" antigravity", "")
                if name != ".claude/settings.json"
                else text.replace("token.py", "token.py gemini"),
            }
            for what, broken in breaks.items():
                with self.subTest(f"{name}: {what}"):
                    self.write(name, broken)
                    self.assertIn(f"{name}: the guard", self.problems())
            self.write(name, text)

    def test_claude_file_with_its_own_rules(self):
        self.write("ml/CLAUDE.md", "@AGENTS.md\nAnother rule\n")
        self.assertIn("ml/AGENTS.md: needs a CLAUDE.md", self.problems())

    def test_deleted_rules_file(self):
        subprocess.run(["git", "add", "-A"], cwd=self.root, check=True)
        (self.root / "ml/AGENTS.md").unlink()
        self.assertIn("AGENTS.md: `ml/AGENTS.md` does not exist", self.problems())

    def test_rules_name_a_missing_page(self):
        for page in ("docs/gone.md", "tasks/gone.md", "docs/gone/"):
            with self.subTest(page):
                self.write("ml/AGENTS.md", f"See `{page}`.\n")
                self.assertIn(f"`{page}` does not exist", self.problems())

    def test_spec_without_status(self):
        self.write("docs/specs/SPEC-a.md", "# A\n")
        self.assertIn("SPEC-a.md: say `Status", self.problems())

    def test_code_names_a_missing_doc(self):
        self.write("src/a.py", "# see docs/gone.md\n")
        self.assertIn("src/a.py:1: `docs/gone.md`", self.problems())


if __name__ == "__main__":
    unittest.main()
