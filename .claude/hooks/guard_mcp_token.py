#!/usr/bin/env python3
"""Pre-tool hook: keep the MCP connector token out of the transcript and out of git.

The token is the secret part of the production `/mcp/<token>` path (SPEC-agent-tools v2). It lives
only in Vercel's env and the owner's mcp-connector-url.txt, and the repo is public. Denies:
- a Bash command that names mcp-connector-url.txt or its folder ~/.config/jp_ski_map, outside a
  `git` command (so `git grep` or a commit message may mention the name), and a Read or Grep of
  either (reading the file prints the token);
- a Bash `git commit` while the tracked changes add an `/mcp/<token>`-shaped path.
Reads the hook JSON on stdin; prints a deny decision on stdout, or nothing to allow. The optional
argument names whose hook format to use: none for Claude Code (.claude/settings.json), `gemini`
(.gemini/settings.json) or `antigravity` (.agents/hooks.json).
Tested by scripts/test-guard-mcp-token.sh (run in CI).
"""

import json
import os
import re
import subprocess
import sys

SECRET_FILE = "mcp-connector-url.txt"
SECRET_DIR = ".config/jp_ski_map"
# 20+ URL-safe characters right after /mcp/. A file such as services/mcp/mlflow.db or the
# placeholder /mcp/<HAKUBA_MCP_TOKEN> is shorter or has other characters, so it doesn't match.
TOKEN_PATH = re.compile(r"/mcp/[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])")
SEGMENT_SPLIT = re.compile(r"&&|\|\||[;|\n]")
GIT_COMMIT = re.compile(r"\bgit\b[^;&|]*\bcommit\b")
GIT_DASH_C = re.compile(r"\bgit\s+-C\s+(\S+)[^;&|]*\bcommit\b")


AGENT = sys.argv[1] if len(sys.argv) > 1 else "claude"
SHELL_TOOLS = {"Bash", "run_shell_command", "run_command"}
READ_TOOLS = {"Read", "Grep", "read_file", "read_many_files", "grep_search", "view_file"}
PATH_KEYS = ("file_path", "path", "dir_path", "include", "Path", "AbsolutePath", "SearchPath")


def deny(reason: str) -> None:
    out: dict = {"decision": "deny", "reason": reason}
    if AGENT == "claude":
        out = {
            "hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": "deny",
                "permissionDecisionReason": reason,
            }
        }
    print(json.dumps(out))


def added_token_lines(cwd: str) -> list[str]:
    # shortcut: diffs tracked files against HEAD (staged and unstaged, so `git commit -a` and
    # `git add x && git commit` are covered); a file first added in the same command is missed.
    diff = subprocess.run(
        ["git", "diff", "HEAD", "--no-color", "--unified=0"],
        cwd=cwd,
        capture_output=True,
        text=True,
    )
    if diff.returncode != 0:  # no HEAD yet: compare the index with the empty tree
        diff = subprocess.run(
            ["git", "diff", "--cached", "--no-color", "--unified=0"],
            cwd=cwd,
            capture_output=True,
            text=True,
        )
    return [
        line
        for line in diff.stdout.splitlines()
        if line.startswith("+") and not line.startswith("+++") and TOKEN_PATH.search(line)
    ]


def main() -> None:
    event = json.load(sys.stdin)
    if AGENT == "antigravity":
        tool, tool_input = event["toolCall"]["name"], event["toolCall"].get("args") or {}
    else:
        tool, tool_input = event.get("tool_name", ""), event.get("tool_input") or {}
    cwd = event.get("cwd") or "."
    # Gemini CLI's shell tool can start in another folder; Cwd covers the same idea in Antigravity.
    folder = tool_input.get("dir_path") or tool_input.get("Cwd") or ""

    if tool in SHELL_TOOLS:
        command = tool_input.get("command") or tool_input.get("CommandLine") or ""
        cwd = os.path.join(cwd, os.path.expanduser(folder))
        # shortcut: splits on shell operators without parsing quotes; a quoted `;` only adds a segment.
        segments = (seg.strip() for seg in SEGMENT_SPLIT.split(command))
        if SECRET_DIR in cwd or any(
            not seg.startswith("git ") and (SECRET_FILE in seg or SECRET_DIR in seg)
            for seg in segments
        ):
            deny(
                f"{SECRET_FILE} holds the MCP connector token; reading it would put the secret in "
                "the transcript. Use the placeholder /mcp/<HAKUBA_MCP_TOKEN>, or ask the owner."
            )
            return
        dash_c = GIT_DASH_C.search(command)
        repo = os.path.join(cwd, os.path.expanduser(dash_c.group(1).strip("'\""))) if dash_c else cwd
        if GIT_COMMIT.search(command) and added_token_lines(repo):
            deny(
                "The changes to commit add an /mcp/<token>-shaped path, which looks like the MCP "
                "connector token, and the repo is public. Replace it with /mcp/<HAKUBA_MCP_TOKEN> "
                "(find it with `git diff HEAD | grep /mcp/`), then commit."
            )
            return
    elif tool in READ_TOOLS:
        paths = str([tool_input.get(key) for key in PATH_KEYS])
        if SECRET_FILE in paths or SECRET_DIR in paths:
            deny(f"{SECRET_FILE} holds the MCP connector token; don't read it. Ask the owner.")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:  # Gemini CLI and Antigravity run the tool when a hook crashes
        if AGENT == "claude":
            raise
        deny(f"The MCP-token guard failed ({type(error).__name__}: {error}); fix the hook first.")
