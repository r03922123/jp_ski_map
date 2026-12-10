from pathlib import Path

PKG = Path(__file__).resolve().parents[2]  # ml/timetable_vlm
REPO = PKG.parents[1]
GOLD_DIR = REPO / "data" / "bus" / "timetables" / "2026-27"  # the app's reviewed records
SOURCES = REPO / "data" / "bus" / "sources.json"
OUT = PKG / "out"  # gitignored: crops, labels, renders, predictions (third-party poster)
PRINTED = OUT / "printed"  # <route>.png crop and <route>.json printed label
DATA = PKG / "data"  # gitignored: training JSONL
ADAPTERS = PKG / "adapters"  # gitignored: LoRA weights
MANIFEST = PKG / "printed_manifest.json"  # committed: per-route counts and split
MODEL = "mlx-community/Qwen2.5-VL-3B-Instruct-4bit"
