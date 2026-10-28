import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CFG = json.loads((ROOT / "config" / "narad.json").read_text())

NOTION_TOKEN = os.environ.get("NOTION_TOKEN", "")
NOTION_DS = os.environ.get("NOTION_DATA_SOURCE_ID", "")  # v2 data-source form
TG_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "")
TG_ALLOWED = {int(x) for x in os.environ.get("TELEGRAM_ALLOWED_IDS", "").split(",") if x.strip()}
WORK_DIR = Path(os.environ.get("NARAD_WORK_DIR", str(Path.home() / "Work")))
DB_PATH = os.environ.get("NARAD_DB", "/data/narad.db")
MEMORY_DIR = Path(os.environ.get("NARAD_MEMORY_DIR", "/data/memory"))
POLL_SECONDS = int(os.environ.get("NARAD_POLL_SECONDS", "60"))
OPENCODE_BIN = os.environ.get("OPENCODE_BIN", "opencode")

MODEL_ALLOWLIST = set(CFG["model_allowlist"])


def cost_gate(model: str) -> None:
    """Fail closed: anything not explicitly on the free allowlist is blocked."""
    if model not in MODEL_ALLOWLIST:
        raise PermissionError(f"model {model!r} not on free allowlist - refused")


def check_env() -> list[str]:
    missing = [k for k, v in [("NOTION_TOKEN", NOTION_TOKEN), ("NOTION_DATA_SOURCE_ID", NOTION_DS),
                              ("TELEGRAM_BOT_TOKEN", TG_TOKEN)] if not v]
    if os.environ.get("TELEGRAM_ALLOWED_IDS") and not TG_ALLOWED:
        missing.append("TELEGRAM_ALLOWED_IDS(unparsable)")
    return missing
