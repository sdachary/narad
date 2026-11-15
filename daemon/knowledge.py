"""Read-only Knowledge Mode (R1): FTS5 index over wiki, repos, Notion, run history.
No action tools - read-only R&D context for the owner."""
import os
import re
import sqlite3
import time
from pathlib import Path
from typing import List, Dict, Any, Optional

import daemon.config as cfg
import daemon.db as db


def _index_dir() -> Path:
    return Path(cfg.MEMORY_DIR) / "knowledge"

def _index_db() -> Path:
    return _index_dir() / "index.db"

SCHEMA = """
CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5(
    source,        -- 'wiki' | 'repo' | 'notion' | 'run' | 'lesson'
    path,          -- file path or notion_id
    title,         -- document title
    content,       -- full text content
    tags,          -- comma-separated tags for filtering
    ts,            -- timestamp (unix)
    tokenize='porter unicode61'
);

CREATE TABLE IF NOT EXISTS index_metadata(
    key TEXT PRIMARY KEY,
    value TEXT
);
"""


def init_index() -> sqlite3.Connection:
    """Initialize the FTS5 index database."""
    _index_dir().mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(_index_db())
    conn.executescript(SCHEMA)
    conn.commit()
    return conn


def get_conn() -> sqlite3.Connection:
    """Get or create index connection."""
    if not _index_db().exists():
        return init_index()
    return sqlite3.connect(_index_db())


def index_wiki() -> int:
    """Index all markdown files in the wiki."""
    conn = get_conn()
    wiki_root = Path(cfg.MEMORY_DIR).parent / "wiki"  # /home/deepak/Work/wiki
    if not wiki_root.exists():
        wiki_root = Path("/home/deepak/Work/wiki")
    count = 0
    
    for md_file in wiki_root.rglob("*.md"):
        try:
            text = md_file.read_text(encoding="utf-8", errors="ignore")
            title = md_file.stem
            rel_path = str(md_file.relative_to(wiki_root))
            
            conn.execute("""
                INSERT INTO docs(source, path, title, content, tags, ts)
                VALUES(?, ?, ?, ?, ?, ?)
            """, ("wiki", rel_path, title, text, "wiki,docs", time.time()))
            count += 1
        except Exception:
            continue
    
    conn.commit()
    return count


def index_repo(repo_name: str, repo_path: Path) -> int:
    """Index a repository's markdown and code files."""
    conn = get_conn()
    count = 0
    
    # Index markdown files
    for md_file in repo_path.rglob("*.md"):
        try:
            if ".git" in md_file.parts:
                continue
            text = md_file.read_text(encoding="utf-8", errors="ignore")
            rel_path = str(md_file.relative_to(repo_path))
            
            conn.execute("""
                INSERT INTO docs(source, path, title, content, tags, ts)
                VALUES(?, ?, ?, ?, ?, ?)
            """, ("repo", f"{repo_name}/{rel_path}", md_file.stem, text, f"repo,{repo_name},docs", time.time()))
            count += 1
        except Exception:
            continue
    
    # Index key code files (Python, JS, TS, YAML)
    for ext in (".py", ".js", ".ts", ".yaml", ".yml", ".json", ".toml"):
        for code_file in repo_path.rglob(f"*{ext}"):
            try:
                if ".git" in code_file.parts or "node_modules" in code_file.parts or "__pycache__" in code_file.parts:
                    continue
                text = code_file.read_text(encoding="utf-8", errors="ignore")
                if len(text) > 50000:  # Skip huge files
                    continue
                rel_path = str(code_file.relative_to(repo_path))
                
                conn.execute("""
                    INSERT INTO docs(source, path, title, content, tags, ts)
                    VALUES(?, ?, ?, ?, ?, ?)
                """, ("repo", f"{repo_name}/{rel_path}", code_file.name, text, f"repo,{repo_name},code", time.time()))
                count += 1
            except Exception:
                continue
    
    conn.commit()
    return count


def index_notion_tasks() -> int:
    """Index Notion tasks from the runs table (requires DB access)."""
    conn = get_conn()
    agent_conn = db.open_db()
    count = 0
    
    try:
        rows = agent_conn.execute("""
            SELECT id, notion_id, title, status_in, started, finished, outcome, notes, repo
            FROM runs ORDER BY id DESC LIMIT 500
        """).fetchall()
        
        for row in rows:
            content = f"Task: {row['title'] or ''}\nStatus: {row['status_in'] or ''}\nOutcome: {row['outcome'] or ''}\nNotes: {row['notes'] or ''}\nRepo: {row['repo'] or ''}"
            
            conn.execute("""
                INSERT INTO docs(source, path, title, content, tags, ts)
                VALUES(?, ?, ?, ?, ?, ?)
            """, ("run", str(row['id']), row['title'] or f"run-{row['id']}", content, f"run,{row['repo'] or 'unknown'}", row['started'] or time.time()))
            count += 1
    except Exception:
        pass
    
    conn.commit()
    return count


def index_lessons() -> int:
    """Index lessons from the lessons table."""
    conn = get_conn()
    agent_conn = db.open_db()
    count = 0
    
    try:
        rows = agent_conn.execute("""
            SELECT seq, lesson, tags, ts FROM lessons ORDER BY seq DESC LIMIT 500
        """).fetchall()
        
        for row in rows:
            conn.execute("""
                INSERT INTO docs(source, path, title, content, tags, ts)
                VALUES(?, ?, ?, ?, ?, ?)
            """, ("lesson", str(row['seq']), f"Lesson {row['seq']}", row['lesson'], row['tags'] or "lesson", row['ts'] or time.time()))
            count += 1
    except Exception:
        pass
    
    conn.commit()
    return count


def rebuild_index() -> Dict[str, int]:
    """Full rebuild of the knowledge index."""
    conn = init_index()
    # Clear existing
    conn.execute("DELETE FROM docs")
    conn.commit()
    
    results = {}
    results["wiki"] = index_wiki()
    
    # Index registered repos
    repos = cfg.CFG.get("repos", {})
    for repo_name in repos:
        repo_path = Path(cfg.WORK_DIR) / repo_name
        if repo_path.exists():
            results[repo_name] = index_repo(repo_name, repo_path)
        else:
            results[repo_name] = 0
    
    results["notion_tasks"] = index_notion_tasks()
    results["lessons"] = index_lessons()
    
    conn.execute("INSERT OR REPLACE INTO index_metadata(key, value) VALUES(?, ?)",
                 ("last_rebuild", str(time.time())))
    conn.commit()
    conn.close()
    
    return results


def search(query: str, source: Optional[str] = None, limit: int = 20) -> List[Dict[str, Any]]:
    """Search the knowledge index."""
    conn = get_conn()
    
    if source:
        sql = "SELECT source, path, title, snippet(docs, 3, '<mark>', '</mark>', '...', 64) as snippet, tags, ts FROM docs WHERE docs MATCH ? AND source = ? ORDER BY rank LIMIT ?"
        rows = conn.execute(sql, (query, source, limit)).fetchall()
    else:
        sql = "SELECT source, path, title, snippet(docs, 3, '<mark>', '</mark>', '...', 64) as snippet, tags, ts FROM docs WHERE docs MATCH ? ORDER BY rank LIMIT ?"
        rows = conn.execute(sql, (query, limit)).fetchall()
    
    return [
        {"source": r[0], "path": r[1], "title": r[2], "snippet": r[3], "tags": r[4], "ts": r[5]}
        for r in rows
    ]


def get_stats() -> Dict[str, Any]:
    """Get index statistics."""
    conn = get_conn()
    stats = {}
    
    row = conn.execute("SELECT COUNT(*) FROM docs").fetchone()
    stats["total_docs"] = row[0] if row else 0
    
    rows = conn.execute("SELECT source, COUNT(*) FROM docs GROUP BY source").fetchall()
    stats["by_source"] = {r[0]: r[1] for r in rows}
    
    row = conn.execute("SELECT value FROM index_metadata WHERE key='last_rebuild'").fetchone()
    stats["last_rebuild"] = float(row[0]) if row else None
    
    return stats


# --- R&D Mode Chat (read-only, no action tools) ---

RND_SYSTEM_PROMPT = """You are narad's read-only R&D mode. You have access to a knowledge index 
covering the wiki, repository code, run history, and lessons. You CANNOT perform any actions - 
no pushes, no merges, no approvals, no writes of any kind.

Your role: answer questions, synthesize information, find relevant context from the index.
Always cite your sources (source + path). Be precise and helpful for technical discussions.

When the owner asks about a topic, you'll receive relevant index hits as context.
Use them to answer accurately. If the index doesn't have it, say so."""


def rnd_mode_query(question: str, model: str = None) -> str:
    """Process an R&D mode query - search index, return context for model."""
    # Search the index
    hits = search(question, limit=10)
    
    # Format context
    context_parts = []
    for hit in hits:
        context_parts.append(f"[{hit['source']}:{hit['path']}] {hit['snippet']}")
    
    context = "\n\n".join(context_parts) if context_parts else "No relevant index hits."
    
    # In real implementation, this would call the model with the context
    # For now, return the context for the model to use
    return {
        "question": question,
        "context": context,
        "hits": len(hits),
        "system_prompt": RND_SYSTEM_PROMPT
    }