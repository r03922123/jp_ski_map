# hakuba-mcp

An MCP server that lets an AI agent plan a Hakuba ski day with tools: find a place, check snow, rank resorts, get the next shuttle bus and a walking ETA. Each tool is a thin, read-only wrapper over the Hakuba Ski Map HTTP API that trims the response to ids, names, minutes and cm. Spec: [SPEC-agent-tools.md](../../docs/specs/SPEC-agent-tools.md).

Tools: `search_place`, `rank_resorts`, `next_buses`, `route`, `snow_conditions`, `stop_lines`, `line_stops`. Prompt: `plan_ski_day`.

## Connect your AI chat

In Claude, search the directory for [Hakuba Ski Map](https://claude.ai/directory/hakuba-ski-map)
by jie-hong-lin. Sign in, add it and select **Try in chat**. Workspace policies
may limit access. The map also offers **Explore Hakuba** → **Watch tour**.

For manual setup, open the [map's live demo](../../README.md) and choose **Explore Hakuba** →
**Connect an AI assistant**. The setup page at `/connect` gives you the public
server URL. It ends in `/mcp`. Select Streamable HTTP and no authentication.

- [Claude](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) users can add a custom connector in Settings → Connectors.
- [ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) users with access can create an app in Plugins → + → Add custom MCP server on the web.
- Enable Hakuba in a chat and ask “From JR Hakuba Station, which shuttle goes to Happo-One tomorrow at 8 am Japan time?”

Your app must support custom remote MCP servers. Account or workspace restrictions
may apply. The service receives the tool inputs your assistant sends, including
any coordinates. Existing private links still work and should stay private.

Public traffic has a burst allowance of 30 requests per IP and 80 per instance,
refilling at one and eight requests per second respectively. Clients behind the
same proxy can share a limit. On HTTP 429, wait before retrying. Instance limits
reset on cold starts and cannot enforce a global spending ceiling.

## Setup
The Mac's own uv 0.5.9 is too old for this lock, so use uv 0.9.30 through uvx:

```bash
cd services/mcp
uvx --from 'uv==0.9.30' uv sync
```

The server reads `HAKUBA_API_URL` (default `http://127.0.0.1:8010`, the dev API from SPEC.md's commands). To use the deployed API, set it to the production URL.

For local HTTP tests, start the API on port 8010 and run
`.venv/bin/uvicorn hakuba_mcp.remote:app --host 127.0.0.1 --port 8011` here.
From the repository root run `services/mcp/.venv/bin/python scripts/smoke-public-mcp.py`.
Set `PROD_URL` to the site's base URL to test a deployment instead.

## Use it from Claude Code
Register it for your user only (no repo `.mcp.json`, so other sessions in this repo aren't prompted):

```bash
claude mcp add hakuba --scope user \
  --env HAKUBA_API_URL=<production URL, or http://127.0.0.1:8010 for a dev API> \
  -- "$PWD/.venv/bin/hakuba-mcp"
```

Then ask, for example, "I'm at JR Hakuba Station on 2026-12-26, which resort and which bus?" or run the `plan_ski_day` prompt.

## Tool traces (MLflow)
With `MLFLOW_TRACKING_URI` set (and optionally `MLFLOW_EXPERIMENT_ID`, default 0), every tool call is sent to that MLflow server as a trace with one `TOOL` span: name, duration, argument names, and on failure the error type, the invalid argument names, the error code and the API status. Argument values, results and error messages are never sent. Without the URI nothing is sent; production sets none, so it sends nothing. Details: SPEC-agent-tools v4.

## Checks
```bash
uvx --from 'uv==0.9.30' uv run pytest -q
uvx --from 'uv==0.9.30' uv run ruff check
uvx --from 'uv==0.9.30' uv run ruff format --check
uvx --from 'uv==0.9.30' uv run pyright
```

## Eval
Run `uv sync --group eval` first. MLflow grades and logs every run. The offline CI gate uses
saved examples and no model. The default store is local SQLite. Other tracking URIs
require `--mlflow` because evaluation traces include full tool inputs, results and answers.
Use synthetic examples only. Adding `--judge` calls a model API and may incur charges.
Select its model with `--mlflow-judge-model` or accept the provider default with `--mlflow-scorers`.

`evals/trip_questions.json` has 100 dev questions (since 2026-12-18: the earlier 41, the 35 retired held-out questions and 24 new ones, rebalanced to English 40, Japanese 25, Traditional Chinese 18 and Simplified Chinese 17. It had 100 until 2026-11-25, when the 34 that asked for drive times, 13 that needed `nearby_pois`, and 12 crowd questions were dropped, ADR-0010 / ADR-0011), each with the tools it must call and its expected answer (`check`). `evals/run_eval.py` runs each one through headless Claude Code with only this server's tools, then grades it with L2 (six trajectory invariants, in CI) and, with `--judge`, an L3 judge that compares the answer with `check` and the tool output ([ADR-0013](../../docs/adr/0013-agent-eval-invariants.md)).

```bash
uvx --from 'uv==0.9.30' uv run python evals/run_eval.py --runner claude --ablation --out evals/last_run.md
```

- It uses your Claude Code subscription login (run `claude` and `/login` once if it says "Login expired"). It removes `ANTHROPIC_*` variables first, so it never bills API credit.
- The API must be answering: `curl -s "$HAKUBA_API_URL/api/health"`.

These 100 are the **dev** set. `evals/trip_questions_heldout.json` (200 new questions, 2026-12-18, in the same language mix: en 80, ja 50, zh-TW 35, zh-CN 35) is the **test** set; the earlier 100-question test is kept as `trip_questions_heldout_v1.json` and counts as used. The report lists passes by language and by capability. Run the test set only to report a version already chosen on dev (SPEC-agent-tools, Eval v5). Check its labels against the live data first:

```bash
HAKUBA_API_URL=<API URL> uvx --from 'uv==0.9.30' uv run python evals/check_heldout.py --live
HAKUBA_API_URL=<API URL> uvx --from 'uv==0.9.30' uv run python evals/run_eval.py --runner claude --questions evals/trip_questions_heldout.json --open-blind <candidate version> --out evals/last_run_heldout.md  # once: it breaks the seal
```

To compare runs in MLflow (each question also gets a trace of its tool calls, with its pass/fail):

```bash
uvx --from 'uv==0.9.30' uv sync --group eval
HAKUBA_API_URL=<API URL> uvx --from 'uv==0.9.30' uv run python evals/run_eval.py --mlflow --out evals/last_run.md
uvx --from 'uv==0.9.30' uv run mlflow ui --backend-store-uri sqlite:///mlflow.db --port 5001
```

**The grader is MLflow's** (since 2026-12-19): L2 is a code scorer over the six invariants, each also logged on its own (`invariant_<name>`), and with `--judge` L3 is MLflow's built-in ExpectationsGuidelines (`correctness`) and Guidelines (`useful`) judges, which call the judge model's API with its key from your environment. Their pass rate is the report's and the CI gate's (`--baseline`), and the old CLI judge doesn't run. The comparison file lines them up with the old L2:

```bash
OPENAI_API_KEY=... HAKUBA_API_URL=<API URL> uvx --from 'uv==0.9.30' uv run python evals/run_eval.py --runner claude --judge --mlflow-scorers --mlflow-judge-model openai:/gpt-4.1-mini --questions evals/trip_questions_heldout.json --save-trajectories evals/heldout.jsonl --compare-out evals/grader_comparison.md
```

Control runs, each reported on its own:

```bash
HAKUBA_API_URL=<API URL> uvx --from 'uv==0.9.30' uv run python evals/run_eval.py --runner claude --ablate snow
```

```bash
HAKUBA_API_URL=<API URL> uvx --from 'uv==0.9.30' uv run python evals/run_eval.py --runner claude --questions evals/tool_selection.json
```

Add `--grade-only evals/heldout.jsonl` (in place of the run) to re-grade the saved answers without running the agent again.

Last run: [evals/last_run.md](evals/last_run.md) (2026-11-26, deployed API, 41 questions: 40 of 41 passed, 0.98 ± 0.02 SE, 95% interval 0.87–1.00).
