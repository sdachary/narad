"""
Context Handoff Protocol — Structured summaries for MCP Hub memory.
Enables clean model switches without losing session context.
"""

import json
import time
import hashlib
from dataclasses import dataclass, asdict
from typing import Optional
from pathlib import Path

try:
    import mcp_hub
    HUB_AVAILABLE = True
except ImportError:
    HUB_AVAILABLE = False

    class mcp_hub:
        @staticmethod
        async def memory_write(key, value, namespace="narad"):
            pass
        @staticmethod
        async def memory_read(key, namespace="narad"):
            return None
        @staticmethod
        async def memory_list(namespace="narad"):
            return []


@dataclass
class HandoffContext:
    version: int = 1
    session_id: str = ""
    from_model: str = ""
    to_model: str = ""
    timestamp: float = 0.0

    objective: str = ""
    completed: list = None
    in_progress: list = None
    blockers: list = None

    critical_files: list = None
    decisions: list = None
    open_questions: list = None

    active_card: str = ""
    card_progress: dict = None

    token_budget: int = 50000

    def __post_init__(self):
        if self.completed is None: self.completed = []
        if self.in_progress is None: self.in_progress = []
        if self.blockers is None: self.blockers = []
        if self.critical_files is None: self.critical_files = []
        if self.decisions is None: self.decisions = []
        if self.open_questions is None: self.open_questions = []
        if self.card_progress is None: self.card_progress = {}
        if not self.session_id:
            self.session_id = hashlib.md5(str(time.time()).encode()).hexdigest()[:12]
        if not self.timestamp:
            self.timestamp = time.time()

    def to_dict(self):
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict):
        return cls(**data)


class ContextHandoff:
    """Manages structured context handoffs via MCP Hub memory."""

    NAMESPACE = "narad"
    KEY_PREFIX = "handoff_"

    def __init__(self, session_id: str = None):
        self.session_id = session_id or hashlib.md5(str(time.time()).encode()).hexdigest()[:12]
        self.context = HandoffContext(session_id=self.session_id)

    def set_objective(self, objective: str):
        self.context.objective = objective

    def add_completed(self, item: str):
        if item not in self.context.completed:
            self.context.completed.append(item)

    def add_in_progress(self, item: str):
        if item not in self.context.in_progress:
            self.context.in_progress.append(item)

    def add_blocker(self, item: str):
        if item not in self.context.blockers:
            self.context.blockers.append(item)

    def add_critical_file(self, path: str, lines: str = ""):
        entry = f"{path}:{lines}" if lines else path
        if entry not in self.context.critical_files:
            self.context.critical_files.append(entry)

    def add_decision(self, decision: str):
        if decision not in self.context.decisions:
            self.context.decisions.append(decision)

    def add_open_question(self, question: str):
        if question not in self.context.open_questions:
            self.context.open_questions.append(question)

    def set_active_card(self, card_id: str, progress: dict = None):
        self.context.active_card = card_id
        if progress:
            self.context.card_progress = progress

    def set_models(self, from_model: str, to_model: str):
        self.context.from_model = from_model
        self.context.to_model = to_model

    async def write(self) -> bool:
        """Write handoff to MCP Hub memory."""
        if not HUB_AVAILABLE:
            # Fallback: write to local file
            path = Path(f".context/handoff_{self.session_id}.json")
            path.parent.mkdir(exist_ok=True)
            path.write_text(json.dumps(self.context.to_dict(), indent=2))
            return True

        key = f"{self.KEY_PREFIX}{self.session_id}"
        try:
            await mcp_hub.memory_write(key, self.context.to_dict(), self.NAMESPACE)
            return True
        except Exception as e:
            print(f"[ContextHandoff] Write failed: {e}")
            return False

    @classmethod
    async def read(cls, session_id: str) -> Optional["ContextHandoff"]:
        """Read handoff from MCP Hub memory."""
        if not HUB_AVAILABLE:
            path = Path(f".context/handoff_{session_id}.json")
            if path.exists():
                data = json.loads(path.read_text())
                handoff = cls(session_id)
                handoff.context = HandoffContext.from_dict(data)
                return handoff
            return None

        key = f"{cls.KEY_PREFIX}{session_id}"
        try:
            data = await mcp_hub.memory_read(key, cls.NAMESPACE)
            if data:
                handoff = cls(session_id)
                handoff.context = HandoffContext.from_dict(data)
                return handoff
        except Exception as e:
            print(f"[ContextHandoff] Read failed: {e}")
        return None

    @classmethod
    async def list_recent(cls, limit: int = 10) -> list[dict]:
        """List recent handoff sessions."""
        if not HUB_AVAILABLE:
            path = Path(".context")
            if not path.exists():
                return []
            files = sorted(path.glob("handoff_*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
            return [{"session_id": f.stem.replace("handoff_", ""), "mtime": f.stat().st_mtime} for f in files[:limit]]

        try:
            keys = await mcp_hub.memory_list(cls.NAMESPACE)
            handoff_keys = [k for k in keys if k.startswith(cls.KEY_PREFIX)]
            return [{"session_id": k.replace(cls.KEY_PREFIX, "")} for k in handoff_keys[:limit]]
        except Exception:
            return []

    def to_prompt(self) -> str:
        """Format as LLM-readable context block."""
        c = self.context
        lines = [
            f"=== CONTEXT HANDOFF v{c.version} ===",
            f"Session: {c.session_id} | From: {c.from_model} → To: {c.to_model}",
            f"Objective: {c.objective}",
            "",
            f"COMPLETED ({len(c.completed)}):",
            *( [f"  ✓ {x}" for x in c.completed[-10:]] or ["  (none)"] ),
            "",
            f"IN PROGRESS ({len(c.in_progress)}):",
            *( [f"  ↳ {x}" for x in c.in_progress] or ["  (none)"] ),
            "",
            f"BLOCKERS ({len(c.blockers)}):",
            *( [f"  ✗ {x}" for x in c.blockers] or ["  (none)"] ),
            "",
            f"CRITICAL FILES ({len(c.critical_files)}):",
            *( [f"  📄 {x}" for x in c.critical_files[-8:]] or ["  (none)"] ),
            "",
            f"DECISIONS ({len(c.decisions)}):",
            *( [f"  → {x}" for x in c.decisions[-5:]] or ["  (none)"] ),
            "",
            f"OPEN QUESTIONS ({len(c.open_questions)}):",
            *( [f"  ? {x}" for x in c.open_questions[-5:]] or ["  (none)"] ),
            "",
            f"Active Card: {c.active_card or '(none)'}",
            f"Token Budget: {c.token_budget:,}",
        ]
        return "\n".join(lines)


async def create_handoff_for_switch(
    from_model: str,
    to_model: str,
    objective: str,
    completed: list,
    in_progress: list,
    blockers: list = None,
    critical_files: list = None,
    decisions: list = None,
    open_questions: list = None,
    active_card: str = "",
    card_progress: dict = None,
    session_id: str = None,
) -> ContextHandoff:
    """Convenience function to create and write a handoff before model switch."""
    handoff = ContextHandoff(session_id)
    handoff.set_models(from_model, to_model)
    handoff.set_objective(objective)
    handoff.context.completed = completed or []
    handoff.context.in_progress = in_progress or []
    handoff.context.blockers = blockers or []
    handoff.context.critical_files = critical_files or []
    handoff.context.decisions = decisions or []
    handoff.context.open_questions = open_questions or []
    handoff.set_active_card(active_card, card_progress)
    await handoff.write()
    return handoff