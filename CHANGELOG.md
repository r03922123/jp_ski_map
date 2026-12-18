# Changelog

All notable user-facing, data, and architecture changes to **Hakuba Ski Map** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and Google documentation style: entries are ordered reverse-chronologically, grouped by change type, and focused on observable behaviour rather than commit noise.

## [Unreleased]

### Added
- **Search by meaning**: place search now also finds Chinese, misspelled and translated names that share no word with our data, such as 鹿岛枪 for Kashimayari. Search text goes to Cloudflare Workers AI; if it is slow or down, search works as before ([SPEC-place-search.md](docs/specs/SPEC-place-search.md) v1.12).
- **Agent eval on MLflow scorers (trial)**: `run_eval.py --mlflow-scorers` grades the logged traces with `mlflow.genai.evaluate`: L2 as a code scorer, L3 as MLflow's built-in ExpectationsGuidelines (against each question's `check`) and Guidelines judges (`grounded` opt-in; `--mlflow-judges` picks judges and `--mlflow-reuse-run` reuses unchanged ones), with per-layer pass rates and the ablation as MLflow metrics and a per-question comparison with the old grader, which still decides pass/fail ([SPEC-agent-tools.md](docs/specs/SPEC-agent-tools.md)).

### Changed
- **Agent eval precision**: tool-call precision now counts every call, so a repeat of an earlier successful call with the same arguments is a wasted call, and L2 fails a question whose precision is below 0.8 (`--min-tool-precision`) with `low_tool_precision`. Questions with no tool call are not gated; recall is unchanged ([SPEC-agent-tools.md](docs/specs/SPEC-agent-tools.md)).

## [2026-12-02] — 2026–27 Shuttle Season & 2-VLM Timetable Pipeline

### Added
- **Complete 2026–27 shuttle timetables & Valhalla estimates** ([#184](https://github.com/r03922123/jp_ski_map/pull/184), [#186](https://github.com/r03922123/jp_ski_map/pull/186)):
  - Transcribed and validated all 37 active routes from `26-27-New-Timetable_v2.pdf` across Lines `E`, `F`, `G`, `H`, `I`, `L`, `N`, `O`, `R`, `T`, `V` (including `V2` early/peak/late/spring seasonal variants), `Konayuki` night shuttle, and `Gurutto` (`Line-GO`), intentionally excluding `Line-HAS`.
  - Generated deterministic Valhalla monotonic road-time offset artifacts in `data/bus/estimates/2026-27/` for all `blankTimesAreServed` routes (`G1`–`G9`, `F1`–`F6`, `E4`, `I2`, `N1`).
- **2026–27 hotel bus stops & open-licence provenance** ([#184](https://github.com/r03922123/jp_ski_map/pull/184)):
  - Added `Hakuba Amber Resort by Jade Villa` and `Jade Chalet` with Overture Maps Places (`CDLA-Permissive-2.0`) coordinates, and registered `High Village Hakuba` and `Rakuten STAY VILLA Hakuba` as `not located yet` per [ADR-0004](docs/adr/0004-open-coordinate-sources.md) and [DATA-LICENSES.md](DATA-LICENSES.md).
  - Updated 2026–27 stop aliases (`Traumerei`, `Hotel La Vigne Hakuba`, `Omachi Onsenkyo Ent.(Cafe Hinoki)`, `JR Hakuba Sta.`, `JR Kamishiro Sta.`, `JR Minami Otari Sta.`, etc.).
- **Local 2-VLM consensus & Valhalla timetable pipeline** ([#183](https://github.com/r03922123/jp_ski_map/pull/183)):
  - Added vector-text-aware PyMuPDF route cropping (`ml/timetable_vlm/src/timetable_vlm/pdf_crop.py`) with dynamic bottom-bound detection (`G9`, markerless `KN`) and `Line-HAS` exclusion.
  - Added sequential MLX extraction (`PaddleOCR-VL-4bit` + `Qwen3-VL-4B-Instruct-4bit`, optional `Qwen3-VL-8B` tiebreaker), tri-state canonical IR (`HH:MM`, blank served vs explicit `-` skip), `validate_bus` consensus gating, and self-contained HTML diff/estimation reports.
  - Registered the `timetables` stage (`--offline` replay support) in `pipeline/` and documented it in [SPEC-pipeline.md](docs/specs/SPEC-pipeline.md) and [SPEC-bus-schedules.md](docs/specs/SPEC-bus-schedules.md).

### Changed
- **Source manifest**: Updated `data/bus/sources.json` to `"season": "2026-27"` pointing to `26-27-New-Timetable_v2.pdf` and `26-27-New-Route-Map_v2.pdf`, with explicit `"season": "2025-26"` tags on legacy assets ([#186](https://github.com/r03922123/jp_ski_map/pull/186)).
- **Source scraper**: Widened `_NEW_SEASON` regex in `services/api/src/hakuba_api/bus/check_sources.py` to match `_v2.pdf` operator uploads ([#183](https://github.com/r03922123/jp_ski_map/pull/183)).
- **Security**: Updated `cross-spawn` to `7.1.2` in `apps/web` ([#185](https://github.com/r03922123/jp_ski_map/pull/185)).

## [2026-11-27] — Bus Journey UX & Route Links

### Added
- **Route numbers & official timetable links**: Displayed the shuttle route code on bus options and linked each option directly to the official timetable PDF/image from its matching season ([#182](https://github.com/r03922123/jp_ski_map/pull/182)).
- **Bus sorting & total duration**: Added arrival-time vs. walk-time sorting in the bus panel and displayed combined walk + bus travel time while keeping untimed trips in departure order ([#181](https://github.com/r03922123/jp_ski_map/pull/181)).

## [2026-11-26] — Web Architecture Cleanup & CI Hardening

### Changed
- **CI runtime**: Migrated GitHub Actions `pyvalhalla` job to `setup-uv` v7 and Node 24 actions ([#173](https://github.com/r03922123/jp_ski_map/pull/173)).
- **Frontend state & map shell refactoring**: Consolidated map card handling ([#180](https://github.com/r03922123/jp_ski_map/pull/180)), trip destination state ([#179](https://github.com/r03922123/jp_ski_map/pull/179)), map camera controls ([#178](https://github.com/r03922123/jp_ski_map/pull/178)), and trip reducer ([#177](https://github.com/r03922123/jp_ski_map/pull/177)); removed unused crowd-v2 code ([#176](https://github.com/r03922123/jp_ski_map/pull/176)).
- **Docs**: Updated [SPEC-agent-tools.md](docs/specs/SPEC-agent-tools.md) for drive/MCP tool behaviour ([#174](https://github.com/r03922123/jp_ski_map/pull/174)).
