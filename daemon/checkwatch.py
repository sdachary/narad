"""Check-watcher (G4, M1/M6): poll open narad/* PRs and enable GitHub auto-merge
for Tier A repos when all conditions are met. The merge decision is GitHub's -
narad holds no credential that writes the default branch.

Fail-closed rules:
- no credential, no checks, or checks pending past MAX_RETRIES -> no merge
- conditions come from the pushed_pr merges row for the head sha (tier A, caps,
  done-criteria); a missing or unsatisfying row means no enable
- dry-run (§6.5): until a repo has DRY_RUN_N recorded merges, conditions-met PRs
  only announce + record decision=dry-run-would-merge, nothing fires
- every decision row/notify is sha+decision deduped: one line per PR per state
"""
import asyncio
import json
import os
import re
import time
import urllib.request

import daemon.config as cfg
from daemon import db, dryrun, gitops
from daemon.api import get_event_stream, StreamEvent, EventType

CHECK_INTERVAL = 600  # seconds between watch ticks
MAX_RETRIES = 2       # pending-check cycles per PR before fail-closed

_last_tick = 0.0
_tokenless: set[str] = set()

# Station tracking for Collider visualization
# Maps (repo, sha) -> current station index (0-5 for POLL,PICK,EXECUTE,VERIFY,APPROVE,PUSH)
_station_cache: dict[tuple[str, str], int] = {}

STATIONS = ["POLL", "PICK", "EXECUTE", "VERIFY", "APPROVE", "PUSH"]


def _owner_repo(name: str) -> tuple[str, str]:
    url = (cfg.CFG.get("repos") or {}).get(name, "")
    m = re.search(r"github\.com[:/](.+)/(.+?)(?:\.git)?$", url)
    if not m:
        raise RuntimeError(f"registry url for {name} is not a GitHub repo")
    return m.group(1), m.group(2)


def _api(name: str, path: str, method: str = "GET", payload: dict | None = None):
    tok = os.environ.get(f"GITHUB_TOKEN_{name.upper()}")
    if not tok:
        return None
    owner, repo = _owner_repo(name)
    req = urllib.request.Request(
        f"https://api.github.com/repos/{owner}/{repo}/{path}",
        method=method,
        data=json.dumps(payload).encode() if payload is not None else None,
        headers={"Authorization": f"Bearer {tok}",
                 "Accept": "application/vnd.github+json",
                 "X-GitHub-Api-Version": "2022-11-28",
                 "Content-Type": "application/json"})
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read())


def open_prs(name: str) -> list[dict]:
    prs = _api(name, "pulls?state=open&per_page=50") or []
    return [p for p in prs if str(p["head"]["ref"]).startswith("narad/")]


def checks_state(name: str, sha: str) -> tuple[str, list[str]]:
    """'green' | 'red' | 'pending' | 'none' (none = fail closed, not green)."""
    data = _api(name, f"commits/{sha}/check-runs?per_page=100") or {}
    runs = data.get("check_runs") or []
    if not runs:
        return "none", []
    pending = [r["name"] for r in runs if r["status"] != "completed"]
    if pending:
        return "pending", pending
    red = [r["name"] for r in runs
           if r["conclusion"] not in ("success", "skipped", "neutral")]
    return ("red", red) if red else ("green", [])


def _row_once(conn, repo: str, sha: str, decision: str, **cols) -> bool:
    """Record a merges row once per (repo, sha, decision). Returns True if new."""
    seen = conn.execute("SELECT 1 FROM merges WHERE repo=? AND sha=? AND decision=? LIMIT 1",
                        (repo, sha, decision)).fetchone()
    if seen:
        return False
    db.record_merge_audit(conn, repo=repo, card="", sha=sha, tier="A", files=0, lines=0,
                          done_check=cols.get("done_check", ""), decision=decision,
                          executor="checkwatch")
    conn.commit()
    return True


def _merged_count(conn, repo: str) -> int:
    return conn.execute(
        "SELECT COUNT(*) FROM merges WHERE repo=? AND decision IN "
        "('auto_merge_enabled','narad_merged')", (repo,)).fetchone()[0]


def _conditions_ok(conn, repo: str, sha: str) -> tuple[bool, str]:
    """§4.1 conditions from the pushed_pr row narad recorded at push time."""
    row = conn.execute("SELECT tier, files, lines, done_check FROM merges "
                       "WHERE repo=? AND sha=? AND decision='pushed_pr' LIMIT 1",
                       (repo, sha)).fetchone()
    if row is None:
        return False, "no pushed_pr record for this sha"
    if row["tier"] != "A":
        return False, f"tier {row['tier']}"
    caps = cfg.CFG.get("caps") or {}
    if row["files"] > caps.get("max_files", 10) or row["lines"] > caps.get("max_lines", 500):
        return False, "over blast-radius caps"
    done = (row["done_check"] or "").split()
    tail = done[-1] if done else ""
    if tail == "no-done-criteria" or "-" in tail:
        return False, "done-criteria not all green"
    return True, ""


def watch_pr(conn, name: str, pr: dict, notify) -> None:
    ref, sha = pr["head"]["ref"], pr["head"]["sha"]
    if pr.get("state") == "closed" and pr.get("merged"):
        if _row_once(conn, name, sha, "narad_merged"):
            notify(f"merged {ref} ({sha[:8]}) in {name} (by GitHub)")
            # Emit RUN_ADVANCED for merged (station 5 PUSH complete)
            _emit_run_advanced(sha, name, "merged", "PR merged by GitHub", "merged")
        return
    state, names = checks_state(name, sha)
    if state == "none":
        return  # fail closed: nothing to read
    if state == "pending":
        row = conn.execute("SELECT count FROM watch_retries WHERE ref=?", (ref,)).fetchone()
        n = (row["count"] if row else 0) + 1
        if n > MAX_RETRIES:
            if _row_once(conn, name, sha, "checks_timed_out"):
                conn.execute("DELETE FROM watch_retries WHERE ref=?", (ref,))
                conn.commit()
                notify(f"checks still pending after {MAX_RETRIES} watch cycles on {ref} "
                       f"({sha[:8]}) - fail closed, owner merges")
        else:
            conn.execute("INSERT INTO watch_retries(ref, count, updated) VALUES(?,?,?) "
                         "ON CONFLICT(ref) DO UPDATE SET count=?, updated=?",
                         (ref, n, time.time(), n, time.time()))
            conn.commit()
        return
    if state == "red":
        if _row_once(conn, name, sha, "checks_red"):
            notify(f"checks red on {ref} ({sha[:8]}) in {name}: {', '.join(names[:4])}")
        return
    # green: all §4.1 conditions, then the dry-run qualifier gate (G5)
    ok, why = _conditions_ok(conn, name, sha)
    if not ok:
        if _row_once(conn, name, sha, f"auto_merge_blocked:{why[:40]}"):
            notify(f"{ref} ({sha[:8]}) green but not auto-mergeable: {why}")
        return
    state, why = dryrun.status(conn, name)
    if state != "live":
        tag = "SUSPENDED" if state == "suspended" else "DRY-RUN"
        if _row_once(conn, name, sha, "dry-run-would-merge"):
            notify(f"{tag} would merge {ref} ({sha[:8]}) in {name} - conditions met, "
                   f"announce only ({why}); owner: /agree {sha[:8]} or /disagree {sha[:8]}")
        # Emit RUN_ADVANCED for dry-run qualification (station 4 APPROVE pending)
        _emit_run_advanced(sha, name, "dryrun_pending", f"Dry-run pending: {why}", "await")
        return
    first_enable = _merged_count(conn, name) == 0
    if _row_once(conn, name, sha, "auto_merge_enabled"):
        try:
            _api(name, f"pulls/{pr['number']}/auto-merge", method="PUT",
                 payload={"merge_method": "squash"})
        except Exception as e:  # noqa: BLE001 - recorded, next tick can retry
            db.log_event(conn, "auto_merge_failed", f"{name} {sha[:8]}: {e}")
            notify(f"enabling auto-merge failed for {ref}: {e}")
            return
        extra = (" Owner (O9): enable branch protection on the default branch - "
                 "GitHub > repo > Settings > Branches > Add branch protection rule: "
                 "require pull request + require status checks to pass.") if first_enable else ""
        notify(f"auto-merge enabled for {ref} ({sha[:8]}) in {name} - GitHub merges when "
               f"green ({why}){extra}")
        # Emit RUN_ADVANCED for auto-merge enabled (station 5 PUSH)
        _emit_run_advanced(sha, name, "auto_merge_enabled", f"Auto-merge enabled: {why}", "auto_merge_enabled")


def tick(conn, notify=print) -> int:
    """One watch pass over every Tier A repo. Returns PRs examined."""
    global _last_tick
    now = time.time()
    if now - _last_tick < CHECK_INTERVAL:
        return 0
    if db.get_flag(conn, "global_freeze"):
        return 0
    _last_tick = now
    seen = 0
    for name in (cfg.CFG.get("repos") or {}):
        if gitops.tier_for(name) != "A":
            continue
        if not os.environ.get(f"GITHUB_TOKEN_{name.upper()}"):
            if name not in _tokenless:
                _tokenless.add(name)
                db.log_event(conn, "watcher_no_token",
                             f"check-watcher blind for {name}: no GITHUB_TOKEN_{name.upper()}")
            continue
        try:
            prs = open_prs(name)
        except Exception as e:  # noqa: BLE001 - API hiccup must not kill the loop
            db.log_event(conn, "watcher_error", f"{name}: {e}")
            continue
        for pr in prs:
            seen += 1
            try:
                # Determine current station for this PR
                sha = pr["head"]["sha"]
                repo = name
                
                # Get checks state
                cstate, _ = checks_state(name, sha)

                # Get dryrun status
                dryrun_state, _ = dryrun.status(conn, name)

                # Determine current station
                current_station = _get_station_for_pr(pr, cstate, dryrun_state)
                
                # Check if station changed
                if _update_station(conn, repo, sha, current_station):
                    # Station changed, emit RUN_ADVANCED event
                    station_name = STATIONS[current_station]
                    _emit_station_advanced(sha, repo, current_station, 
                                          f"Advanced to {station_name}", 
                                          "station_advanced")
                
                # Continue with normal watch_pr logic
                watch_pr(conn, name, pr, notify)
            except Exception as e:  # noqa: BLE001
                db.log_event(conn, "watcher_error", f"{name} {pr['head']['ref']}: {e}")
    return seen


def _emit_run_advanced(sha: str, repo: str, station: str, message: str, state: str) -> None:
    """Emit RUN_ADVANCED event for Collider."""
    event_stream = get_event_stream()
    if not event_stream:
        return
    event = StreamEvent(
        type=EventType.RUN_ADVANCED,
        payload={
            "sha": sha,
            "repo": repo,
            "station": station,
            "message": message,
            "state": state,
        },
        sequence=event_stream._next_seq()
    )
    # Fire and forget
    asyncio.create_task(get_event_stream().publish(event))


def _get_station_for_pr(pr: dict, checks_state: str, dryrun_state: str) -> int:
    """Determine current station index (0-5) for a PR based on its state."""
    # PR is merged -> station 5 (PUSH)
    if pr.get("state") == "closed" and pr.get("merged"):
        return 5
    
    # Checks are red -> station 2 (EXECUTE) or 3 (VERIFY) depending on state
    if checks_state == "red":
        return 3  # VERIFY (checks failed)
    
    # Checks are pending -> station 1 (PICK) or 2 (EXECUTE)
    if checks_state == "pending":
        return 2  # EXECUTE (checks running)
    
    # Checks are green
    if checks_state == "green":
        # Check dryrun status
        if dryrun_state == "live":
            # Live -> auto-merge enabled or pending owner approval
            return 4  # APPROVE (awaiting owner approval or auto-merge)
        elif dryrun_state == "dry-run":
            return 3  # VERIFY (dry-run, awaiting owner /agree)
        elif dryrun_state == "suspended":
            return 2  # EXECUTE (suspended back to dry-run)
        else:
            return 3  # VERIFY (default for green checks)
    
    # Checks none/unknown -> station 0 (POLL)
    return 0


def _update_station(conn, repo: str, sha: str, new_station: int) -> bool:
    """Update station cache and return True if station changed."""
    key = (repo, sha)
    old_station = _station_cache.get(key, -1)
    if old_station != new_station:
        _station_cache[key] = new_station
        return True
    return False


def _emit_station_advanced(sha: str, repo: str, station: int, message: str, state: str) -> None:
    """Emit RUN_ADVANCED event for station transition."""
    event_stream = get_event_stream()
    if not event_stream:
        return
    event = StreamEvent(
        type=EventType.RUN_ADVANCED,
        payload={
            "sha": sha,
            "repo": repo,
            "station": station,
            "message": message,
            "state": state,
        },
        sequence=event_stream._next_seq()
    )
    # Fire and forget
    asyncio.create_task(get_event_stream().publish(event))
