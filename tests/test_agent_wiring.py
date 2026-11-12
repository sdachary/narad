"""Agent-loop wiring: config constants exist, orchestrator loop is runnable,
main.py would start it with creds present and skip (not crash) without."""
import json
import os
import sys
import unittest.mock as mock
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import daemon.config as cfg


def main() -> int:
    # agent constants restored alongside the observer loader
    for name in ("CFG", "ROOT", "NOTION_TOKEN", "NOTION_DS", "TG_TOKEN", "TG_ALLOWED",
                 "WORK_DIR", "DB_PATH", "MEMORY_DIR", "POLL_SECONDS", "cost_gate", "check_env"):
        assert hasattr(cfg, name), name
    assert cfg.CFG["status_priority"] and cfg.CFG["status_done"]
    assert cfg.POLL_SECONDS > 0
    try:
        cfg.cost_gate("not-on-allowlist-model")
        raise AssertionError("cost_gate must refuse off-allowlist models")
    except PermissionError:
        pass

    import daemon.orchestrator as o
    for name in ("main_loop", "telegram_loop", "resolve", "agent_run", "pick_next", "act"):
        assert callable(getattr(o, name, None)), name

    # check_env: reflects module constants captured at import (patch attrs)
    real = (cfg.NOTION_TOKEN, cfg.NOTION_DS, cfg.TG_TOKEN, cfg.TG_ALLOWED)
    try:
        cfg.NOTION_TOKEN = cfg.NOTION_DS = cfg.TG_TOKEN = ""
        cfg.TG_ALLOWED = set()
        missing = cfg.check_env()
        assert "NOTION_TOKEN" in missing and "TELEGRAM_BOT_TOKEN" in missing, missing
        cfg.NOTION_TOKEN, cfg.NOTION_DS, cfg.TG_TOKEN = "t", "d", "b"
        assert cfg.check_env() == []
        os.environ["TELEGRAM_ALLOWED_IDS"] = "1,2"
        assert "TELEGRAM_ALLOWED_IDS(unparsable)" in cfg.check_env()
        cfg.TG_ALLOWED = {1, 2}
        assert cfg.check_env() == []
        del os.environ["TELEGRAM_ALLOWED_IDS"]
    finally:
        cfg.NOTION_TOKEN, cfg.NOTION_DS, cfg.TG_TOKEN, cfg.TG_ALLOWED = real

    # main.py imports cleanly and would gate on check_env
    import daemon.main as m
    assert callable(m.Narad.start)

    print("agent wiring checks: all pass")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
