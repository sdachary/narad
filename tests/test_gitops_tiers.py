"""G2 checks: tier lookup, blast-radius caps, protected-path globs, numstat."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import daemon.config as cfg
import daemon.gitops as gitops

cfg.CFG = json.loads((Path(__file__).resolve().parents[1] / "config" / "narad.json").read_text())


def main() -> int:
    # tier lookup (§5 owner table)
    assert gitops.tier_for("/tmp/karma") == "A"
    assert gitops.tier_for("/tmp/vishwakarma") == "B"
    assert gitops.tier_for("/tmp/prayog") == "C"
    assert gitops.tier_for("/tmp/narad") == "never-auto"
    assert gitops.tier_for("/tmp/some-new-repo") == "C"  # unknown = unverified

    # blast-radius caps
    assert gitops.caps_ok({"numstat": (10, 500)})
    assert not gitops.caps_ok({"numstat": (11, 500)})
    assert not gitops.caps_ok({"numstat": (10, 501)})
    assert gitops.caps_ok({})  # missing numstat -> under cap

    # protected-path globs (§6.2)
    assert gitops.touches_protected(["ci.yml"], "") is False
    for hit in [".github/workflows/ci.yml", "app/package-lock.json", "poetry.lock",
                ".env.production", "server.key", "id_rsa_backup", "deploy.yml",
                "rules/guardrails.md", "wrangler.toml"]:
        assert gitops.touches_protected([hit], ""), hit
    # protected word in added lines
    assert gitops.touches_protected(["app.py"], "+def cost_gate():\n+x")

    # numstat from a real staged diff
    with tempfile.TemporaryDirectory() as d:
        run = lambda *a: subprocess.run(["git", "-C", d, *a], capture_output=True)
        run("init", "-q")
        run("-c", "user.email=t@t", "-c", "user.name=t", "commit", "--allow-empty", "-qm", "init")
        (Path(d) / "a.py").write_text("x = 1\n" * 30)
        (Path(d) / "notes.txt").write_text("hi\n")
        run("add", "-A")
        info = gitops.stage_and_diff(d)
        assert info["numstat"] == (2, 31), info["numstat"]  # 30 + 1 lines
        assert info["protected"] is False

    print("G2 tier/caps/protected checks: all pass")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
