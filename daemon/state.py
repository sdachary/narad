"""
State manager for Narad.
Uses SQLite for structured data (runs, state, config) and JSONL for event logs.
"""
import asyncio
import json
import aiosqlite
from contextlib import asynccontextmanager
from dataclasses import dataclass, asdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, AsyncGenerator
import logging

logger = logging.getLogger("narad.state")


@dataclass
class Run:
    id: Optional[int] = None
    app_name: str = ""
    environment: str = ""
    status: str = "pending"  # pending, running, completed, failed
    started_at: Optional[datetime] = None
    finished_at: Optional[datetime] = None
    outcome: Optional[str] = None  # ok, error, warning
    details: Dict = None
    plugin_results: Dict = None

    def __post_init__(self):
        if self.details is None:
            self.details = {}
        if self.plugin_results is None:
            self.plugin_results = {}
        if self.started_at is None:
            self.started_at = datetime.utcnow()


@dataclass
class Event:
    timestamp: datetime
    level: str  # info, warning, error, debug
    source: str  # plugin name or system
    message: str
    details: Dict = None
    run_id: Optional[int] = None

    def __post_init__(self):
        if self.details is None:
            self.details = {}
        if self.timestamp is None:
            self.timestamp = datetime.utcnow()


class StateManager:
    """Manages persistent state using SQLite + JSONL."""
    
    def __init__(self, data_dir: str = "/data"):
        self.data_dir = Path(data_dir)
        self.db_path = self.data_dir / "narad.db"
        self.events_dir = self.data_dir / "events"
        self.events_dir.mkdir(parents=True, exist_ok=True)
        self._db: Optional[aiosqlite.Connection] = None
        self._event_file: Optional[Path] = None
        self._event_file_handle = None
    
    async def initialize(self) -> None:
        """Initialize database and create tables."""
        self._db = await aiosqlite.connect(self.db_path)
        self._db.row_factory = aiosqlite.Row
        await self._create_tables()
        await self._open_event_file()
        logger.info(f"State manager initialized: {self.db_path}")
    
    async def _create_tables(self) -> None:
        """Create database tables if they don't exist."""
        schema = """
        CREATE TABLE IF NOT EXISTS runs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            app_name TEXT NOT NULL,
            environment TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            started_at TEXT NOT NULL,
            finished_at TEXT,
            outcome TEXT,
            details TEXT,
            plugin_results TEXT
        );
        
        CREATE TABLE IF NOT EXISTS app_config (
            app_name TEXT PRIMARY KEY,
            config TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        
        CREATE TABLE IF NOT EXISTS global_state (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        
        CREATE INDEX IF NOT EXISTS idx_runs_app_env ON runs(app_name, environment);
        CREATE INDEX IF NOT EXISTS idx_runs_status ON runs(status);
        CREATE INDEX IF NOT EXISTS idx_runs_started ON runs(started_at);
        """
        await self._db.executescript(schema)
        await self._db.commit()
    
    async def _open_event_file(self) -> None:
        """Open today's event log file for appending."""
        today = datetime.utcnow().strftime("%Y-%m-%d")
        self._event_file = self.events_dir / f"{today}.jsonl"
        self._event_file_handle = open(self._event_file, "a", buffering=1)
    
    async def close(self) -> None:
        """Close database and event file."""
        if self._db:
            await self._db.close()
            self._db = None
        if self._event_file_handle:
            self._event_file_handle.close()
            self._event_file_handle = None
    
    # Run operations
    async def create_run(self, run: Run) -> int:
        """Create a new run and return its ID."""
        async with self._db.execute(
            """INSERT INTO runs (app_name, environment, status, started_at, details, plugin_results)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (run.app_name, run.environment, run.status, 
             run.started_at.isoformat(), 
             json.dumps(run.details), json.dumps(run.plugin_results))
        ) as cursor:
            await self._db.commit()
            return cursor.lastrowid
    
    async def update_run(self, run_id: int, **kwargs) -> None:
        """Update run fields."""
        if not kwargs:
            return
        
        # plugin_results is merged per-plugin, not overwritten
        if "plugin_results" in kwargs:
            async with self._db.execute(
                "SELECT plugin_results FROM runs WHERE id = ?", (run_id,)
            ) as cursor:
                row = await cursor.fetchone()
            existing = json.loads(row["plugin_results"]) if row and row["plugin_results"] else {}
            existing.update(kwargs.pop("plugin_results"))
            kwargs["plugin_results"] = existing
        
        # Convert datetime to ISO string
        for key, value in kwargs.items():
            if isinstance(value, datetime):
                kwargs[key] = value.isoformat()
            elif isinstance(value, dict):
                kwargs[key] = json.dumps(value)
        
        fields = ", ".join(f"{k} = ?" for k in kwargs)
        values = list(kwargs.values()) + [run_id]
        
        await self._db.execute(
            f"UPDATE runs SET {fields} WHERE id = ?",
            values
        )
        await self._db.commit()
    
    async def finish_run(self, run_id: int, outcome: str, details: Dict = None) -> None:
        """Mark a run as finished."""
        await self.update_run(
            run_id,
            status="completed",
            finished_at=datetime.utcnow(),
            outcome=outcome,
            details=details or {}
        )
    
    async def get_run(self, run_id: int) -> Optional[Run]:
        """Get a run by ID."""
        async with self._db.execute("SELECT * FROM runs WHERE id = ?", (run_id,)) as cursor:
            row = await cursor.fetchone()
            if row:
                return self._row_to_run(row)
        return None
    
    async def get_runs(
        self, 
        app_name: Optional[str] = None,
        environment: Optional[str] = None,
        status: Optional[str] = None,
        limit: int = 100,
        offset: int = 0
    ) -> List[Run]:
        """Query runs with filters."""
        query = "SELECT * FROM runs WHERE 1=1"
        params = []
        
        if app_name:
            query += " AND app_name = ?"
            params.append(app_name)
        if environment:
            query += " AND environment = ?"
            params.append(environment)
        if status:
            query += " AND status = ?"
            params.append(status)
        
        query += " ORDER BY started_at DESC LIMIT ? OFFSET ?"
        params.extend([limit, offset])
        
        runs = []
        async with self._db.execute(query, params) as cursor:
            async for row in cursor:
                runs.append(self._row_to_run(row))
        return runs
    
    def _row_to_run(self, row) -> Run:
        return Run(
            id=row["id"],
            app_name=row["app_name"],
            environment=row["environment"],
            status=row["status"],
            started_at=datetime.fromisoformat(row["started_at"]),
            finished_at=datetime.fromisoformat(row["finished_at"]) if row["finished_at"] else None,
            outcome=row["outcome"],
            details=json.loads(row["details"]) if row["details"] else {},
            plugin_results=json.loads(row["plugin_results"]) if row["plugin_results"] else {},
        )
    
    # Event operations
    async def log_event(self, event: Event) -> None:
        """Append event to JSONL file."""
        if not self._event_file_handle:
            await self._open_event_file()
        
        event_data = {
            "timestamp": event.timestamp.isoformat(),
            "level": event.level,
            "source": event.source,
            "message": event.message,
            "details": event.details,
            "run_id": event.run_id,
        }
        
        self._event_file_handle.write(json.dumps(event_data) + "\n")
        self._event_file_handle.flush()
    
    async def get_events(
        self,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
        level: Optional[str] = None,
        source: Optional[str] = None,
        limit: int = 1000
    ) -> List[Event]:
        """Query events from JSONL files."""
        events = []
        files_to_check = []
        
        if start_date and end_date:
            current = start_date.date()
            end = end_date.date()
            while current <= end:
                files_to_check.append(self.events_dir / f"{current.isoformat()}.jsonl")
                current = current + timedelta(days=1)
        else:
            # Default to today
            files_to_check.append(self.events_dir / f"{datetime.utcnow().strftime('%Y-%m-%d')}.jsonl")
        
        for file_path in files_to_check:
            if not file_path.exists():
                continue
            with open(file_path) as f:
                for line in f:
                    try:
                        data = json.loads(line)
                        if level and data.get("level") != level:
                            continue
                        if source and data.get("source") != source:
                            continue
                        events.append(Event(
                            timestamp=datetime.fromisoformat(data["timestamp"]),
                            level=data["level"],
                            source=data["source"],
                            message=data["message"],
                            details=data.get("details", {}),
                            run_id=data.get("run_id"),
                        ))
                        if len(events) >= limit:
                            return events
                    except json.JSONDecodeError:
                        continue
        
        return events[-limit:]
    
    # Global state
    async def set_state(self, key: str, value: Any) -> None:
        """Set global state value."""
        await self._db.execute(
            """INSERT OR REPLACE INTO global_state (key, value, updated_at)
               VALUES (?, ?, ?)""",
            (key, json.dumps(value), datetime.utcnow().isoformat())
        )
        await self._db.commit()
    
    async def get_state(self, key: str, default: Any = None) -> Any:
        """Get global state value."""
        async with self._db.execute(
            "SELECT value FROM global_state WHERE key = ?", (key,)
        ) as cursor:
            row = await cursor.fetchone()
            if row:
                return json.loads(row["value"])
        return default
    
    # App config
    async def set_app_config(self, app_name: str, config: Dict) -> None:
        await self._db.execute(
            """INSERT OR REPLACE INTO app_config (app_name, config, updated_at)
               VALUES (?, ?, ?)""",
            (app_name, json.dumps(config), datetime.utcnow().isoformat())
        )
        await self._db.commit()
    
    async def get_app_config(self, app_name: str) -> Optional[Dict]:
        async with self._db.execute(
            "SELECT config FROM app_config WHERE app_name = ?", (app_name,)
        ) as cursor:
            row = await cursor.fetchone()
            if row:
                return json.loads(row["config"])
        return None
    
    @asynccontextmanager
    async def transaction(self) -> AsyncGenerator[aiosqlite.Connection, None]:
        """Context manager for database transactions."""
        async with self._db.execute("BEGIN") as cursor:
            try:
                yield self._db
                await self._db.commit()
            except Exception:
                await self._db.rollback()
                raise


# Imports
import aiosqlite
from dataclasses import dataclass, asdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, AsyncGenerator
import logging
import json
import asyncio
from contextlib import asynccontextmanager
from dataclasses import dataclass, asdict
from typing import Any, Dict, List, Optional, AsyncGenerator
from datetime import datetime, timedelta
from pathlib import Path
import logging