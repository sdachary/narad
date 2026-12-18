"""Phase 1 foundation: shipped contracts validate; every agent is deny-all."""
import json
import subprocess
import sys
from pathlib import Path

import jsonschema
import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def test_shipped_contracts_validate():
    schema = json.loads((ROOT / "apps/subagent.schema.json").read_text())
    jsonschema.Draft7Validator.check_schema(schema)
    contracts = sorted((ROOT / "apps").glob("*.yaml"))
    assert contracts, "no subagent contract shipped"
    for path in contracts:
        jsonschema.validate(yaml.safe_load(path.read_text()), schema)


def test_every_agent_config_is_deny_all_with_allowlist():
    files = sorted((ROOT / "agents").glob("narad-*.md"))
    assert [p.name for p in files] == [
        "narad-chitragupta.md", "narad-darpan.md", "narad-fno.md",
        "narad-nisha.md", "narad-sadhan.md", "narad-sampada.md",
        "narad-vishwakarma.md",
    ]
    for path in files:
        text = path.read_text()
        assert text.startswith("---\n"), path.name
        meta = yaml.safe_load(text.split("---", 2)[1])
        assert meta["tools"] == "deny", path.name
        assert meta["allow"], path.name


def test_delegation_validator_accepts_shipped_contract():
    from daemon.subagent_delegation import validate_subagent_contract
    assert validate_subagent_contract(str(ROOT / "apps/nisha-subagent.yaml")) is True


def test_private_subagent_overlay_is_never_tracked():
    """Option C: the runtime overlay stays private; only the schema-valid contract is committed."""
    ignore_lines = (ROOT / ".gitignore").read_text().splitlines()
    assert "apps/nisha/subagent.private.yaml" in ignore_lines
    tracked = subprocess.run(
        ["git", "ls-files", "apps/nisha"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.split()
    assert tracked == [], "private runtime overlay must not be tracked: " + ", ".join(tracked)
