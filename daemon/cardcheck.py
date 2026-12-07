"""The one scoping validator (D6).

A card is cold-pickable only when it states a goal, a target repo from the
registry, constraints, a verify command and done-criteria. Enforced hard at
pick_next and advisory at card creation (dashboard POST /api/card, hub
narad_create_card) - both call this same function so the rules cannot drift.

Since the move to Jira (2026-12-01) cards are authored as markdown sections
(`## Verify`, `## Acceptance criteria`, `## Constraints`) rather than flat
`Verify:` lines, and the repo is the issue component (already resolved into
card["repo"]). Both forms are accepted; the section must still exist.
"""
import re

import daemon.executor as executor

GOAL_MIN = 8
# Flat "Key: value" lines OR markdown headings ("## Verify", "### Done").
_LINE = {
    "verify": re.compile(r"(?mi)^\s*(?:#{1,6}\s*)?(verify|verification|test[s]?)\b\s*:?"),
    "done": re.compile(r"(?mi)^\s*(?:#{1,6}\s*)?(done|done[- ]criteria|acceptance(?:\s+criteria)?)\b\s*:?"),
    "constraints": re.compile(r"(?mi)^\s*(?:#{1,6}\s*)?(constraints?|guardrails?|limits?)\b\s*:?"),
}


def validate_card(card: dict) -> tuple[bool, list[str]]:
    """(ok, problems). `card` is {"title","desc", "repo", ...} as jira_tasks builds it."""
    title = (card.get("title") or "").strip()
    desc = card.get("desc") or ""
    problems: list[str] = []
    if len(title) < GOAL_MIN:
        problems.append("goal: title is missing or too vague (say what the change is)")
    # The component (= card["repo"]) is authoritative; fall back to parsing the text.
    comp = (card.get("repo") or "").strip()
    repos = [comp] if comp and comp in executor.registry() else executor.resolve_repos(title, desc)
    if not repos:
        problems.append("repos: no target repo - set the issue component (or add a 'Repo: <name>' line) "
                        f"(known: {', '.join(sorted(executor.registry())) or 'none configured'})")
    for key, rx in _LINE.items():
        if not rx.search(desc):
            problems.append(f"{key}: no '{key.capitalize()}:' line or heading in the description")
    return (not problems, problems)


def enforced() -> bool:
    """NARAD_CARDCHECK=off is the documented escape hatch (board-wide halt relief)."""
    import os
    return os.environ.get("NARAD_CARDCHECK", "enforce").strip().lower() != "off"


def already_notified(conn, notion_id: str) -> bool:
    import sqlite3
    try:
        return conn.execute("SELECT 1 FROM events WHERE kind='card_blocked' AND text LIKE ? LIMIT 1",
                            (f"%{notion_id}%",)).fetchone() is not None
    except sqlite3.OperationalError:  # bare test DB with no events table
        return False


def note_blocked(conn, page: dict, problems: list[str]) -> None:
    """One event per card, ever (no nag loop), naming every problem."""
    import sqlite3

    import daemon.db as db
    if already_notified(conn, page["id"]):
        return
    try:
        db.log_event(conn, "card_blocked",
                     f"{page['id']} {page.get('title', '')[:80]} :: " + "; ".join(problems))
    except sqlite3.OperationalError:  # bare test DB with no events table: skipping still works
        pass
