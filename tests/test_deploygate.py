"""G7 deploy gate tests: deploy workflows require CI checks (second gate),
needs-you shows deploy results with version + URL.
Focus: portfolio (narad's frontend) only - uses GitHub Pages."""
import yaml
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import daemon.needsyou as ny


REPO_ROOT = Path(__file__).resolve().parents[1].parent  # /home/deepak/Work
WORKSPACES = {
    "portfolio": REPO_ROOT / "portfolio",
}


def load_workflow(path: Path) -> dict:
    return yaml.safe_load(path.read_text())


def test_portfolio_deploy_requires_ci():
    """portfolio deploy.yml has needs: [build, ci] (second gate)."""
    wf = load_workflow(WORKSPACES["portfolio"] / ".github/workflows/deploy.yml")
    deploy_job = wf["jobs"]["deploy"]
    needs = deploy_job.get("needs", [])
    assert "ci" in needs, f"deploy needs ci, got {needs}"
    assert "build" in needs, f"deploy needs build, got {needs}"


def test_deploy_results_in_needsyou():
    """needsyou.add_deploy_result records version + URL for panel."""
    import sqlite3
    from pathlib import Path
    import tempfile

    import daemon.config as cfg
    import daemon.needsyou as ny_mod

    with tempfile.TemporaryDirectory() as d:
        cfg.MEMORY_DIR = Path(d)
        conn = sqlite3.connect(":memory:")
        conn.row_factory = sqlite3.Row
        conn.executescript("""
            CREATE TABLE needs_you(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              repo TEXT NOT NULL, card TEXT NOT NULL, sha TEXT NOT NULL,
              tier TEXT NOT NULL, action TEXT NOT NULL, created REAL NOT NULL,
              state TEXT DEFAULT 'waiting', deploy_version TEXT, deploy_url TEXT
            );
        """)
        conn.commit()
        ny_mod._conn = lambda: conn

        # Add deploy result
        ny_mod.add_deploy_result("portfolio", "card-1", "a1b2c3d4", "v2026.11.12", "https://portfolio.example.com")
        
        # get_waiting only returns state='waiting', but add_deploy_result sets state='deployed'
        all_rows = conn.execute("SELECT * FROM needs_you").fetchall()
        assert len(all_rows) == 1
        assert all_rows[0]["deploy_version"] == "v2026.11.12"
        assert all_rows[0]["deploy_url"] == "https://portfolio.example.com"

        # Panel format includes version + URL for deployed state
        lines = ny_mod.format_panel_lines(all_rows)
        assert "v2026.11.12" in lines[0]
        assert "https://portfolio.example.com" in lines[0]


if __name__ == "__main__":
    for fn in [test_portfolio_deploy_requires_ci, test_deploy_results_in_needsyou]:
        fn()
        print(f"{fn.__name__}: pass")
    print("G7 deploy gate (portfolio): all pass")