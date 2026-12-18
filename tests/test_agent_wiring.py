"""Agent-loop wiring: config contract, Jira-native env gate, one command dispatcher."""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import daemon.config as cfg
from daemon import commands, orchestrator


def test_config_contract():
    for name in ("CFG", "ROOT", "WORK_DIR", "DB_PATH", "MEMORY_DIR",
                 "POLL_SECONDS", "MODEL_ALLOWLIST", "TG_ALLOWED", "TG_TOKEN",
                 "cost_gate", "check_env"):
        assert hasattr(cfg, name), name
    assert cfg.CFG["status_priority"] and cfg.CFG["status_done"]
    assert cfg.POLL_SECONDS > 0
    try:
        cfg.cost_gate("not-on-allowlist-model")
        raise AssertionError("cost_gate must refuse off-allowlist models")
    except RuntimeError:
        pass


def test_check_env_is_jira_native():
    keys = ("GITHUB_TOKEN_NARAD", "ATLASSIAN_EMAIL", "ATLASSIAN_API_TOKEN",
            "TELEGRAM_BOT_TOKEN")
    saved = {k: os.environ.get(k) for k in keys}
    try:
        for k in keys:
            os.environ.pop(k, None)
        assert cfg.check_env() == list(keys)
        for k in keys:
            os.environ[k] = "x"
        assert cfg.check_env() == []
    finally:
        for k, v in saved.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v


def test_owner_commands_have_one_dispatcher():
    for name in ("main_loop", "telegram_loop", "resolve", "agent_run", "pick_next", "act"):
        assert callable(getattr(orchestrator, name, None)), name
    assert "run" in commands.ACTIONS
    assert callable(commands.execute)
    src = (Path(__file__).resolve().parents[1] / "daemon" / "orchestrator.py").read_text()
    assert "await commands.execute(" in src
    assert "ROUTED" in src
    import daemon.main as m
    assert callable(m.Narad.start)


def main() -> int:
    test_config_contract()
    test_check_env_is_jira_native()
    test_owner_commands_have_one_dispatcher()
    print("agent wiring checks: all pass")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
