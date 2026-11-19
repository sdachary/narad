"""The one scoping validator (D6).

A card is cold-pickable only when it states a goal, a target repo from the
registry, constraints, a verify command and done-criteria. Enforced hard at
pick_next and advisory at card creation (dashboard POST /api/card, hub
narad_create_card) - both call this same function so the rules cannot drift.
"""
import re

import daemon.config as cfg
import daemon.executor as executor

GOAL_MIN = 8
_LINE = {"verify": re.compile(r"(?m)^\s*(verify|verification|test[s]?)\s*:", re.I),
         "done": re.compile(r"(?m)^\s*(done|done[- ]criteria|acceptance)\s*:", re.I),
         "constraints": re.compile(r"(?m)^\s*(constraints?|guardrails?|limits?)\s*:", re.I)}


def validate_card(card: dict) -> tuple[bool, list[str]]:
    """(ok, problems). `card` is {"title","desc", ...} as github_tasks.fetch_open_tasks builds it."""
    title = (card.get("title") or "").strip()
    desc = card.get("desc") or ""
    problems: list[str] = []
    if len(title) < GOAL_MIN:
        problems.append("goal: title is missing or too vague (say what the change is)")
    repos = executor.resolve_repos(title, desc)
    if not repos:
        problems.append("repos: no target repo - add a 'Repo: <name>' line "
                        f"(known: {', '.join(sorted(executor.registry())) or 'none configured'})")
    for key, rx in _LINE.items():
        if not rx.search(desc):
            problems.append(f"{key}: no '{key.capitalize()}:' line in the description")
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
    except sqlite3.OperationalError:  # bare DB with no events table: skipping still works
        pass
