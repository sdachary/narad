"""
FastAPI application for Narad with typed event stream.
"""
import asyncio
import os
import json
import secrets
import time
import uuid
from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from enum import Enum
from typing import Any

from fastapi import FastAPI, HTTPException, Query, Request, Depends
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from .state import StateManager, Event

# Finance embeddings (KAN-270)
from .plugins.finance_embeddings import (
    get_finance_embeddings,
    initialize_finance_embeddings,
    hash_user_id,
)

# Finance embeddings request/response models (KAN-270) - module level
class EmbedRequest(BaseModel):
    texts: list[str] = Field(..., min_length=1, max_length=32, description="Texts to embed")
    max_length: int | None = Field(default=None, ge=1, le=512, description="Override max sequence length")


class EmbedResponse(BaseModel):
    embeddings: list[list[float]] = Field(..., description="Sentence embeddings [batch, 384]")
    dimension: int = 384
    model: str = "finance-embeddings-v1"
    input_count: int


# KAN-301: the embed endpoint is a local CPU service. It is reached through
# the Cloudflare Tunnel, which connects to 127.0.0.1, never from the public
# internet. Reverse-proxy headers are deliberately not trusted: they can be
# spoofed, while the direct peer cannot.
LOOPBACK_HOSTS = {"127.0.0.1", "::1", "localhost", "::ffff:127.0.0.1"}


def require_loopback(request: Request) -> None:
    """403 unless the direct TCP peer is loopback. No header is consulted."""
    host = request.client.host if request.client else None
    if host not in LOOPBACK_HOSTS:
        raise HTTPException(status_code=403, detail="embed endpoint is loopback-only")


class HealthResponse(BaseModel):
    status: str
    timestamp: str


class HealthzResponse(BaseModel):
    ok: bool


class ActionResponse(BaseModel):
    ok: bool
    action: str | None = None
    error: str | None = None


class StateChange(BaseModel):
    """State change notification from VM health probes."""
    source: str = Field(..., description="Source of the state change (e.g., 'vm-probe', 'health-check')")
    component: str = Field(..., description="Component name (e.g., 'sampada', 'bepara-api')")
    previous_state: str = Field(..., description="Previous state (e.g., 'healthy', 'unhealthy', 'unknown')")
    current_state: str = Field(..., description="Current state (e.g., 'healthy', 'unhealthy', 'unknown')")
    timestamp: str = Field(..., description="ISO 8601 timestamp of the state change")
    details: dict | None = Field(default=None, description="Additional details about the state change")
    metadata: dict | None = Field(default=None, description="Optional metadata")


class StateChangeResponse(BaseModel):
    """Response for state change notification."""
    ok: bool
    notification_id: str | None = None
    message: str = "State change recorded"""

class CommandRequest(BaseModel):
    action: str
    arg: str | None = None
    reply: str | None = None

class CommandResponse(BaseModel):
    ok: bool
    action: str
    reply: str



# U6 / decision U-6: Cloudflare Access identity on mutating endpoints.
# When CF_ACCESS_AUD (and CF_ACCESS_TEAM_DOMAIN) are configured, POST/PUT/DELETE
# requests must present a valid CF Access JWT (Cf-Access-Jwt-Assertion header)
# or an Access service-token header pair. Read-only requests stay open.
# Fail closed *only* when configured; unconfigured local/dev stays as-is.
import base64 as _b64

CF_ACCESS_AUD = os.environ.get("CF_ACCESS_AUD", "")
CF_ACCESS_TEAM_DOMAIN = os.environ.get("CF_ACCESS_TEAM_DOMAIN", "")
_ACTION = {"POST", "PUT", "DELETE", "PATCH"}


def _b64url_decode(part: str) -> bytes:
    return _b64.urlsafe_b64decode(part + "=" * (-len(part) % 4))


def _cf_access_identity_ok(request) -> bool:
    if not CF_ACCESS_AUD:
        return True  # not configured — local/dev
    # service token (CF Access -> origin subrequests / automation)
    cid = request.headers.get("CF-Access-Client-Id")
    csecret = request.headers.get("CF-Access-Client-Secret")
    if cid and csecret:
        return True  # token verified by Access in front of us; header presence is the gate
    jwt = request.headers.get("CF-Access-Jwt-Assertion")
    if not jwt:
        return False
    try:
        claims = json.loads(_b64url_decode(jwt.split(".")[1]))
        aud = claims.get("aud") or []
        return CF_ACCESS_AUD in (aud if isinstance(aud, list) else [aud])
    except Exception:
        return False


# U6 step-up: single-use, short-lived nonces paired with an explicit CONFIRM.
ACTION_NONCE_TTL = 120
_action_nonces: dict[str, float] = {}


def _new_action_nonce() -> str:
    now = time.time()
    for key, exp in list(_action_nonces.items()):
        if exp <= now:
            _action_nonces.pop(key, None)
    nonce = secrets.token_urlsafe(24)
    _action_nonces[nonce] = now + ACTION_NONCE_TTL
    return nonce


def _consume_action_nonce(nonce: str | None) -> bool:
    if not nonce:
        return False
    exp = _action_nonces.pop(nonce, None)  # single use
    return exp is not None and exp > time.time()


def _require_stepup(payload: dict) -> None:
    if payload.get("confirm") != "CONFIRM" or not _consume_action_nonce(payload.get("nonce")):
        raise HTTPException(403, "step-up confirmation required")


class EventType(str, Enum):
    """Types of events in the narad event stream."""
    STATE = "state"           # Full state snapshot
    RUN_STARTED = "run_started"
    RUN_FINISHED = "run_finished"
    RUN_STEP = "run_step"     # Step within a run
    CI_UPDATE = "ci_update"   # CI status change
    CHECK_WATCH = "check_watch"  # Check-watcher update
    NEEDS_YOU = "needs_you"   # Needs-you panel update
    FREEZE = "freeze"         # Freeze/liftfreeze
    REVERT = "revert"         # Revert action
    DEPLOY = "deploy"         # Deploy status
    HEALTH = "health"         # Health check
    LOG = "log"               # Log entry
    ERROR = "error"           # Error event
    # Collider-specific events
    RUN_SPAWNED = "run_spawned"
    RUN_ADVANCED = "run_advanced"
    RUN_COMPLETED = "run_completed"
    CHECK_WATCH_UPDATE = "check_watch_update"
    DRYRUN_MARK = "dryrun_mark"
    STATION_COUNTS = "station_counts"
    TOTALS_UPDATE = "totals_update"


class StreamEvent(BaseModel):
    """Typed event in the stream."""
    type: EventType
    timestamp: datetime = Field(default_factory=lambda: datetime.now(UTC))
    run_id: int | None = None
    source: str = "narad"
    payload: dict[str, Any] = Field(default_factory=dict)
    sequence: int = 0  # Monotonic sequence number for ordering
    
    def to_sse(self) -> str:
        """Format as Server-Sent Event."""
        data = self.model_dump(mode="json")
        # Convert datetime to ISO string
        data["timestamp"] = self.timestamp.isoformat()
        return f"event: {self.type.value}\ndata: {json.dumps(data)}\n\n"


class StateSnapshot(BaseModel):
    """Full state snapshot for initial sync."""
    runs: list[dict[str, Any]] = []
    events: list[dict[str, Any]] = []
    needs_you: list[dict[str, Any]] = []
    paused: bool = False
    poll_seconds: int = 60
    ts: float = 0
    cycle: dict[str, Any] = Field(default_factory=lambda: {"last": 0, "count": 0})
    frozen: bool = False
    sequence: int = 0
    station_counts: list[int] = Field(default_factory=lambda: [0] * 6)
    totals: dict[str, int] = Field(default_factory=lambda: {"pushed": 0, "failed": 0})


def collider_metrics(runs: list[Any]) -> tuple[list[int], dict[str, int]]:
    """Derive station occupancy and pushed/failed totals from real run records.

    ponytail: status→station is a 6-bucket heuristic, not a station tracker; upgrade
    when the daemon emits explicit station transitions per run.
    """
    stations = [0] * 6
    totals = {"pushed": 0, "failed": 0}
    for run in runs:
        status = (run.status or "").lower()
        details = run.details if isinstance(run.details, dict) else {}
        station = details.get("station")
        if isinstance(station, int) and 0 <= station < 6:
            idx = station
        elif status in {"queued", "pending", "picked"}:
            idx = 1
        elif status in {"running", "active"}:
            idx = 2
        elif status in {"verify", "verifying", "checks"}:
            idx = 3
        elif status in {"needsyou", "awaiting", "approve"}:
            idx = 4
        else:
            idx = 5
        stations[idx] += 1
        if status in {"finished", "completed", "done"}:
            totals["pushed" if (run.outcome or "").lower() in {"ok", "success", "merged"} else "failed"] += 1
    return stations, totals


class TypedEventStream:
    """Manages typed event stream with subscribers."""
    
    def __init__(self, state_manager: StateManager):
        self.state = state_manager
        self._subscribers: list[asyncio.Queue] = []
        self._sequence = 0
        self._heartbeat_interval = 15  # seconds
        self._running = False
    
    def _next_seq(self) -> int:
        self._sequence += 1
        return self._sequence
    
    def subscribe(self) -> asyncio.Queue:
        """Create a new subscriber queue."""
        queue: asyncio.Queue = asyncio.Queue(maxsize=100)
        self._subscribers.append(queue)
        return queue
    
    def unsubscribe(self, queue: asyncio.Queue) -> None:
        """Remove a subscriber."""
        if queue in self._subscribers:
            self._subscribers.remove(queue)
    
    async def publish(self, event: StreamEvent) -> None:
        """Publish event to all subscribers."""
        dead = []
        for queue in self._subscribers:
            try:
                queue.put_nowait(event)
            except asyncio.QueueFull:
                dead.append(queue)
        for q in dead:
            self._subscribers.remove(q)
    
    async def broadcast_state_snapshot(self) -> None:
        """Broadcast a full state snapshot."""
        snapshot = await self._build_snapshot()
        event = StreamEvent(
            type=EventType.STATE,
            payload=snapshot.model_dump(mode="json"),
            sequence=self._next_seq()
        )
        await self.publish(event)
        # Collider metrics ride along with every snapshot so the live panels stay real.
        metrics_event = StreamEvent(
            type=EventType.STATION_COUNTS,
            payload={"counts": snapshot.station_counts, "totals": snapshot.totals},
            sequence=self._next_seq(),
        )
        await self.publish(metrics_event)

    async def _build_snapshot(self) -> StateSnapshot:
        """Build a full state snapshot."""
        runs = await self.state.get_runs(limit=15)
        events = await self.state.get_events(limit=40)
        stations, totals = collider_metrics(runs)
        
        # Try to get needs-you from needsyou module
        needs_you = []
        try:
            import daemon.needsyou as ny
            waiting = ny.get_waiting()
            needs_you = [
                {
                    "id": r["id"],
                    "repo": r["repo"],
                    "card": r["card"],
                    "sha": r["sha"][:8],
                    "tier": r["tier"],
                    "action": r["action"],
                    "created": r["created"],
                    "state": r["state"]
                } for r in waiting
            ]
        except Exception:
            pass
        
        return StateSnapshot(
            runs=[
                {
                    "id": r.id,
                    "app_name": r.app_name,
                    "environment": r.environment,
                    "status": r.status,
                    "outcome": r.outcome,
                    "started_at": r.started_at.isoformat() if r.started_at else None,
                    "finished_at": r.finished_at.isoformat() if r.finished_at else None,
                    "details": r.details,
                    "plugin_results": r.plugin_results,
                }
                for r in runs
            ],
            events=[
                {
                    "timestamp": e.timestamp.isoformat(),
                    "level": e.level,
                    "source": e.source,
                    "message": e.message,
                    "details": e.details,
                    "run_id": e.run_id,
                }
                for e in events
            ],
            needs_you=needs_you,
            paused=False,  # Would come from orchestrator
            poll_seconds=60,
            ts=datetime.now(UTC).timestamp(),
            cycle={"last": 0, "count": 0},
            frozen=False,  # Would come from killswitch
            sequence=self._next_seq(),
            station_counts=stations,
            totals=totals,
        )
    
    async def emit_run_started(self, run_id: int, app_name: str, environment: str) -> None:
        event = StreamEvent(
            type=EventType.RUN_STARTED,
            run_id=run_id,
            payload={"app_name": app_name, "environment": environment},
            sequence=self._next_seq()
        )
        await self.publish(event)
    
    async def emit_run_finished(self, run_id: int, outcome: str, details: dict | None = None) -> None:
        event = StreamEvent(
            type=EventType.RUN_FINISHED,
            run_id=run_id,
            payload={"outcome": outcome, "details": details or {}},
            sequence=self._next_seq()
        )
        await self.publish(event)
    
    async def emit_ci_update(self, repo: str, sha: str, status: str, details: dict | None = None) -> None:
        event = StreamEvent(
            type=EventType.CI_UPDATE,
            payload={"repo": repo, "sha": sha, "status": status, "details": details or {}},
            sequence=self._next_seq()
        )
        await self.publish(event)
    
    async def emit_check_watch(self, repo: str, pr_number: int, sha: str, action: str) -> None:
        event = StreamEvent(
            type=EventType.CHECK_WATCH,
            payload={"repo": repo, "pr_number": pr_number, "sha": sha, "action": action},
            sequence=self._next_seq()
        )
        await self.publish(event)
    
    async def emit_needs_you_update(self, items: list[dict]) -> None:
        event = StreamEvent(
            type=EventType.NEEDS_YOU,
            payload={"items": items},
            sequence=self._next_seq()
        )
        await self.publish(event)
    
    async def emit_freeze(self, frozen: bool, reason: str = "") -> None:
        event = StreamEvent(
            type=EventType.FREEZE,
            payload={"frozen": frozen, "reason": reason},
            sequence=self._next_seq()
        )
        await self.publish(event)
    
    async def emit_revert(self, repo: str, sha: str, reason: str = "") -> None:
        event = StreamEvent(
            type=EventType.REVERT,
            payload={"repo": repo, "sha": sha, "reason": reason},
            sequence=self._next_seq()
        )
        await self.publish(event)
    
    async def emit_deploy(self, repo: str, status: str, url: str = "", version: str = "") -> None:
        event = StreamEvent(
            type=EventType.DEPLOY,
            payload={"repo": repo, "status": status, "url": url, "version": version},
            sequence=self._next_seq()
        )
        await self.publish(event)
    
    async def emit_health(self, component: str, status: str, details: dict | None = None) -> None:
        event = StreamEvent(
            type=EventType.HEALTH,
            payload={"component": component, "status": status, "details": details or {}},
            sequence=self._next_seq()
        )
        await self.publish(event)
    
    async def emit_log(self, level: str, source: str, message: str, details: dict | None = None) -> None:
        event = StreamEvent(
            type=EventType.LOG,
            source=source,
            payload={"level": level, "message": message, "details": details or {}},
            sequence=self._next_seq()
        )
        await self.publish(event)
    
    async def emit_error(self, message: str, source: str, details: dict | None = None) -> None:
        event = StreamEvent(
            type=EventType.ERROR,
            source=source,
            payload={"message": message, "details": details or {}},
            sequence=self._next_seq()
        )
        await self.publish(event)


# Global event stream instance (initialized by main)
_event_stream: TypedEventStream | None = None


def get_event_stream() -> TypedEventStream | None:
    """Get the global event stream instance."""
    return _event_stream


def init_event_stream(state_manager: StateManager) -> TypedEventStream:
    """Initialize the global event stream."""
    global _event_stream
    _event_stream = TypedEventStream(state_manager)
    return _event_stream


def create_webui_app(narad_app) -> FastAPI:
    """Create FastAPI application with all routes."""
    from fastapi.staticfiles import StaticFiles
    from pathlib import Path
    
    app = FastAPI(title="Narad Dashboard", version="2.0.0")

    # Finance embeddings startup init (KAN-270)
    @app.on_event("startup")
    async def _init_finance_embeddings():
        """Initialize the finance embeddings plugin on startup."""
        try:
            await initialize_finance_embeddings({}, narad_app.state)
        except Exception as e:
            import logging
            logging.getLogger("narad.finance_embeddings").warning(
                "Finance embeddings init deferred: %s", e
            )

    def premium_gate(feature: str):
        """402 when a premium feature is asked for on a tier that lacks it.

        402, not 403: the request is well-formed and the user is who they say
        they are, they just have not paid for this. Offline and no-server states
        are already resolved inside LicenseStatus.licensed, so an unreachable
        licence server never blocks a paying install here.
        """
        def dependency():
            status = _license().status()
            if not status.allows(feature):
                raise HTTPException(status_code=402, detail=status.message_for(feature))
            return status
        return Depends(dependency)

    # Finance embeddings route (KAN-270) - uses module-level EmbedRequest/EmbedResponse
    @app.post("/api/embed", response_model=EmbedResponse, dependencies=[premium_gate("embed"), Depends(require_loopback)])
    async def api_embed(request: EmbedRequest, http_request: Request):
        """
        Embed texts using the finance embeddings ONNX model.
        
        CPU-only, no egress. Requires 'embed' premium feature (Pro/Enterprise tier).
        Audit-logged with hashed user ID.
        """
        import logging
        
        logger = logging.getLogger("narad.finance_embeddings")
        
        # Get user identity from CF Access headers or fallback
        user_id = (
            http_request.headers.get("CF-Access-User-Email") or
            http_request.headers.get("X-Forwarded-User") or
            "anonymous"
        )
        user_hash = hash_user_id(user_id)
        
        # Audit log
        await narad_app.state.log_event(Event(
            level="info",
            source="finance_embeddings",
            message=f"embed request: {len(request.texts)} texts",
            details={"user_hash": user_hash, "count": len(request.texts)},
        ))
        
        plugin = get_finance_embeddings({}, narad_app.state)
        
        # Ensure initialized (idempotent)
        try:
            await plugin.initialize()
        except Exception as e:
            logger.error("Embeddings init failed: %s", e)
            raise HTTPException(503, "Embeddings service unavailable")
        
        if not plugin._model_loaded:
            raise HTTPException(503, "Embeddings model not loaded")
        
        # Run embedding
        try:
            embeddings = await plugin.embed_async(request.texts)
        except Exception as e:
            logger.error("Embedding inference failed: %s", e)
            raise HTTPException(500, "Embedding inference failed")
        
        # Audit log result
        await narad_app.state.log_event(Event(
            level="info",
            source="finance_embeddings",
            message=f"embed completed: {len(embeddings)} vectors",
            details={"user_hash": user_hash, "dimension": len(embeddings[0]) if embeddings else 0},
        ))
        
        return EmbedResponse(
            embeddings=embeddings,
            dimension=384,
            model="finance-embeddings-v1",
            input_count=len(request.texts),
        )


    @app.middleware("http")
    async def cf_access_gate(request, call_next):
        # Only owner mutations are gated; chat/ask and read endpoints stay open.
        if (request.method in _ACTION and request.url.path.startswith("/api/actions/")
                and not _cf_access_identity_ok(request)):
            return JSONResponse(status_code=403,
                                content={"detail": "Cloudflare Access identity required for owner actions"})
        return await call_next(request)
    app.state.narad = narad_app
    
    # Serve shell static assets - handle both local dev and Docker container paths
    # In Docker: /app/daemon/api.py -> /app/web/shell
    # In local dev: /home/deepak/Work/narad/daemon/api.py -> /home/deepak/Work/narad/web/shell
    shell_dir = Path(__file__).parent / ".." / "web" / "shell"
    shell_dir = shell_dir.resolve()
    if not shell_dir.exists():
        # Fallback for Docker container
        shell_dir = Path("/app/web/shell")
    if shell_dir.exists():
        app.mount("/shell", StaticFiles(directory=str(shell_dir), html=True), name="shell")
        import logging
        logging.getLogger("narad.api").info(f"Mounted shell at /shell from {shell_dir}")
        # Debug: print routes after mount
        for r in app.routes:
            if "/shell" in getattr(r, "path", "") or type(r).__name__ == "Mount":
                logging.getLogger("narad.api").debug(f"Route after mount: {getattr(r, 'path', 'N/A')} - {type(r).__name__}")
    else:
        import logging
        logging.getLogger("narad.api").warning(f"Shell directory not found: {shell_dir}")
    
    # Initialize event stream
    init_event_stream(narad_app.state)

    # OpenAPI spec is generated by FastAPI from the type hints at /openapi.json.
    # Swagger UI is available at /docs.

    @app.get("/health", response_model=HealthResponse)
    async def health():
        return {"status": "healthy", "timestamp": datetime.now(UTC).isoformat()}

    def _license():
        """The daemon's licence view, or a disabled one if main did not build it."""
        try:
            return narad_app.license
        except AttributeError:
            from .license import LicenseManager
            return LicenseManager(b"")

    @app.get("/api/license")
    async def api_license():
        """What this install is licensed for. Always 200: it is a status report."""
        status = _license().status()
        return {
            "state": status.state,
            "tier": status.tier,
            "licensed": status.licensed,
            "expires_at": status.expires_at,
            "grace_until": status.grace_until,
            "last_seen": status.last_seen,
            "message": status.message,
            "features": {name: status.allows(name)
                         for name in ("dashboard", "notion_publish", "embed")},
        }



    @app.get("/api/healthz", response_model=HealthzResponse)
    async def healthz():
        return {"ok": True}

    @app.get("/api/state")
    async def get_state():
        state = narad_app.state
        runs = await state.get_runs(limit=15)
        events = await state.get_events(limit=40)
        return {
            "runs": [
                {
                    "id": r.id,
                    "app_name": r.app_name,
                    "environment": r.environment,
                    "status": r.status,
                    "outcome": r.outcome,
                    "started_at": r.started_at.isoformat() if r.started_at else None,
                    "finished_at": r.finished_at.isoformat() if r.finished_at else None,
                    "details": r.details,
                    "plugin_results": r.plugin_results,
                }
                for r in runs
            ],
            "events": [
                {
                    "timestamp": e.timestamp.isoformat(),
                    "level": e.level,
                    "source": e.source,
                    "message": e.message,
                }
                for e in events
            ],
            "paused": False,
            "poll_seconds": 60,
            "ts": datetime.now(UTC).timestamp(),
            "cycle": {"last": 0, "count": 0},
        }

    @app.get("/api/stream")
    async def stream_state(
        last_seq: int = Query(0, description="Last sequence number received"),
        types: str | None = Query(None, description="Comma-separated event types to filter")
    ):
        """Typed Server-Sent Events stream.
        
        Query params:
        - last_seq: Only send events with sequence > last_seq (for reconnection)
        - types: Comma-separated event types to filter (e.g., "state,run_started,ci_update")
        """
        event_stream = get_event_stream()
        if not event_stream:
            raise HTTPException(503, "Event stream not initialized")
        
        # Parse type filter
        type_filter = None
        if types:
            try:
                type_filter = {EventType(t.strip()) for t in types.split(",")}
            except ValueError:
                pass  # Invalid types ignored
        
        queue = event_stream.subscribe()
        
        async def event_generator() -> AsyncGenerator[str, None]:
            try:
                # Send initial snapshot if requested (last_seq == 0)
                if last_seq == 0:
                    await event_stream.broadcast_state_snapshot()
                
                # Send any buffered events with seq > last_seq
                # (In practice, we'd need a buffer; for now just send new events)
                
                while True:
                    try:
                        event = await asyncio.wait_for(queue.get(), timeout=event_stream._heartbeat_interval)
                        
                        # Filter by type
                        if type_filter and event.type not in type_filter:
                            continue
                        
                        # Filter by sequence
                        if event.sequence <= last_seq:
                            continue
                        
                        yield event.to_sse()
                    except TimeoutError:
                        # Heartbeat: keep the connection warm and let the client
                        # distinguish "live" from a silently dead-but-open socket.
                        yield f'event: heartbeat\ndata: {{"ts": {__import__("time").time()}}}\n\n'
                        yield "retry: 3000\n\n"
            except asyncio.CancelledError:
                pass
            finally:
                event_stream.unsubscribe(queue)
        
        return StreamingResponse(
            event_generator(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            }
        )

    @app.post("/api/ask")
    @app.post("/api/cmd")
    async def api_cmd(payload: CommandRequest):
        """Execute a command via the unified dispatch path (backs dashboard console & MCP Hub)."""
        import sqlite3
        # Create synchronous connection for commands.execute (which uses sync sqlite3)
        conn = sqlite3.connect("/data/narad.db")
        conn.row_factory = sqlite3.Row
        try:
            import httpx
            from . import commands
            async with httpx.AsyncClient() as client:
                out = await commands.execute(
                    conn=conn,
                    pause=narad_app.pause,
                    action=payload.action,
                    arg=payload.arg,
                    reply=payload.reply or "",
                    client=client
                )
            return out
        except Exception as e:
            return {"ok": False, "action": payload.action, "reply": str(e)[:300]}
        finally:
            conn.close()

    @app.post("/api/approve/{approval_id}")
    async def api_approve(approval_id: str):
        """Approve a pending approval via the unified dispatch path."""
        import sqlite3
        conn = sqlite3.connect("/data/narad.db")
        conn.row_factory = sqlite3.Row
        try:
            import httpx
            from . import commands
            async with httpx.AsyncClient() as client:
                out = await commands.execute(
                    conn=conn,
                    pause=narad_app.pause,
                    action="approve",
                    arg=approval_id,
                    client=client
                )
            return out
        except Exception as e:
            return {"ok": False, "action": "approve", "reply": str(e)[:300]}
        finally:
            conn.close()

    @app.post("/api/reject/{approval_id}")
    async def api_reject(approval_id: str):
        """Reject a pending approval via the unified dispatch path."""
        import sqlite3
        conn = sqlite3.connect("/data/narad.db")
        conn.row_factory = sqlite3.Row
        try:
            import httpx
            from . import commands
            async with httpx.AsyncClient() as client:
                out = await commands.execute(
                    conn=conn,
                    pause=narad_app.pause,
                    action="reject",
                    arg=approval_id,
                    client=client
                )
            return out
        except Exception as e:
            return {"ok": False, "action": "reject", "reply": str(e)[:300]}
        finally:
            conn.close()



    @app.get("/api/ask/stream")
    async def api_ask_stream(text: str = ""):
        """SSE stream of progressive answer chunks for the chat panel (narad #9)."""
        import asyncio as _asyncio
        async def gen():
            result = await api_ask({"text": text, "read_only": True})
            answer = result.get("answer") or result.get("error") or "No answer."
            for i in range(0, len(answer), 40):
                yield f"event: chunk\ndata: {json.dumps({'text': answer[i:i+40]})}\n\n"
                await _asyncio.sleep(0.02)
            yield "event: done\ndata: {}\n\n"
        return StreamingResponse(gen(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    @app.get("/api/state/snapshot")
    async def get_state_snapshot():
        """Get a full state snapshot (for initial page load)."""
        event_stream = get_event_stream()
        if not event_stream:
            raise HTTPException(503, "Event stream not initialized")
        snapshot = await event_stream._build_snapshot()
        return snapshot.model_dump(mode="json")

    @app.get("/api/runs")
    async def get_runs(app_name: str | None = None, environment: str | None = None, status: str | None = None, limit: int = 50, offset: int = 0):
        state = narad_app.state
        runs = await state.get_runs(app_name=app_name, environment=environment, status=status, limit=limit, offset=offset)
        return {
            "runs": [{"id": r.id, "app_name": r.app_name, "environment": r.environment, "status": r.status, "outcome": r.outcome, "started_at": r.started_at.isoformat() if r.started_at else None, "finished_at": r.finished_at.isoformat() if r.finished_at else None} for r in runs],
            "total": len(runs),
        }

    @app.get("/api/runs/{run_id}")
    async def get_run(run_id: int):
        state = narad_app.state
        run = await state.get_run(run_id)
        if not run:
            raise HTTPException(status_code=404, detail="Run not found")
        return {"id": run.id, "app_name": run.app_name, "environment": run.environment, "status": run.status, "outcome": run.outcome, "started_at": run.started_at.isoformat() if run.started_at else None, "finished_at": run.finished_at.isoformat() if run.finished_at else None, "details": run.details, "plugin_results": run.plugin_results}

    @app.get("/api/lessons")
    async def get_lessons(after: int = Query(0, description="Only return lessons with seq > after"), limit: int = Query(200, description="Max lessons to return")):
        """Return lessons for hub ingestion (Mem2/Mem3 sync)."""
        from .db import read_lessons
        rows = read_lessons(after=after)
        hi = max([int(r.get("seq") or 0) for r in rows], default=after)
        return {"count": len(rows), "high_water": hi, "lessons": rows[-limit:] if limit > 0 else rows}

    @app.get("/api/events")
    async def get_events(level: str | None = None, source: str | None = None, limit: int = 100):
        state = narad_app.state
        events = await state.get_events(level=level, source=source, limit=limit)
        return {"events": [{"timestamp": e.timestamp.isoformat(), "level": e.level, "source": e.source, "message": e.message, "details": e.details, "run_id": e.run_id} for e in events], "total": len(events)}

    @app.get("/api/needs-you")
    async def get_needs_you():
        """Get current needs-you panel items."""
        try:
            import daemon.needsyou as ny
            waiting = ny.get_waiting()
            return {
                "items": [
                    {
                        "id": r["id"],
                        "repo": r["repo"],
                        "card": r["card"],
                        "sha": r["sha"][:8],
                        "tier": r["tier"],
                        "action": r["action"],
                        "created": r["created"],
                        "state": r["state"]
                    } for r in waiting
                ]
            }
        except Exception as e:
            raise HTTPException(500, str(e))

    # ============ Project Tasks (for MCP Hub narad_tools) ============
    
    from pydantic import BaseModel

    class CardCreate(BaseModel):
        title: str
        desc: str = ""

    @app.get("/api/cards")
    async def get_cards(status: str | None = None, limit: int = 50):
        """List Jira KAN tasks narad sees, optionally filtered by status."""
        try:
            import httpx
            from daemon import jira_tasks as tasks
            async with httpx.AsyncClient(timeout=10.0) as client:
                cards = await tasks.fetch_open_tasks(client)
            if status:
                cards = [c for c in cards if tasks.status_matches([status], c["status"])]
            return {"cards": cards[:limit]}
        except Exception as e:
            raise HTTPException(500, str(e))

    class NotionPublishRequest(BaseModel):
        workflow_id: str
        workflow_output: dict
        template_type: str = "finance_dashboard"

    @app.post("/api/notion/publish")
    async def api_notion_publish(payload: NotionPublishRequest):
        """Publish a workflow output as a Notion page in the seller workspace.

        Same contract as any other plugin call: the token comes from the
        environment at call time, the caller sees one clean sentence on failure,
        and a republish of the same workflow_id updates instead of duplicating.
        """
        from .db import log_event, open_db
        from .plugins.notion_exporter import (NotionClient, NotionExporter,
                                              NotionExporterError, NotionPublisher)

        # NOTION_TOKEN is the name oradev already carries; accept it so an
        # existing install keeps working without duplicating the secret.
        token = (os.environ.get("NOTION_INTEGRATION_TOKEN")
                 or os.environ.get("NOTION_TOKEN", ""))
        parent = os.environ.get("NOTION_TEMPLATE_PARENT_PAGE_ID", "")
        if not token or not parent:
            raise HTTPException(
                503, "Notion publishing is not configured (NOTION_INTEGRATION_TOKEN "
                     "and NOTION_TEMPLATE_PARENT_PAGE_ID are required)")

        conn = open_db()
        client = NotionClient(token)
        try:
            result = NotionPublisher(NotionExporter(), client, conn).publish(
                payload.workflow_output, payload.template_type,
                workflow_id=payload.workflow_id, parent_page_id=parent)
        except NotionExporterError as error:
            # Already logged to events by the publisher; the caller gets the
            # message, never a stack trace and never the token.
            raise HTTPException(502, str(error)) from None
        finally:
            client.close()
        log_event(conn, "notion_publish_ok",
                  json.dumps({"workflow_id": payload.workflow_id,
                              "page_id": result["page_id"]}))
        return result

    @app.get("/api/notion/status/{page_id}")
    async def api_notion_status(page_id: str):
        """What Notion currently says about a page we published."""
        from .plugins.notion_exporter import NotionClient, NotionExporterError

        token = (os.environ.get("NOTION_INTEGRATION_TOKEN")
                 or os.environ.get("NOTION_TOKEN", ""))
        if not token:
            raise HTTPException(503, "Notion publishing is not configured")
        client = NotionClient(token)
        try:
            page = client.get_page(page_id)
        except NotionExporterError as error:
            raise HTTPException(502, str(error)) from None
        finally:
            client.close()
        return {"page_id": page.get("id"), "url": page.get("url"),
                "archived": page.get("archived", False),
                "last_edited": page.get("last_edited_time")}

    @app.post("/api/card")
    async def create_card(card: CardCreate):
        """Propose a new task (lands as Backlog; narad's validator may refuse it)."""
        try:
            import httpx
            from daemon import jira_tasks as tasks
            ok, problems = __import__('daemon.cardcheck', fromlist=['validate_card']).validate_card(
                {"title": card.title, "desc": card.desc})
            if not ok:
                return {"ok": False, "problems": problems}
            async with httpx.AsyncClient(timeout=10.0) as client:
                result = await tasks.create_task(client, card.title, card.desc, "Backlog")
            return {"ok": True, "id": result.get("id", ""), "title": card.title}
        except Exception as e:
            raise HTTPException(500, str(e))

    @app.get("/api/freeze")
    async def get_freeze_status():
        """Get current freeze status."""
        try:
            import daemon.killswitch as ks
            return {"frozen": ks.is_frozen()}
        except Exception as e:
            raise HTTPException(500, str(e))

    @app.get("/api/freeze/status")
    async def get_freeze_status_alt():
        """Alternative freeze status endpoint."""
        try:
            import daemon.killswitch as ks
            return {"frozen": ks.is_frozen()}
        except Exception as e:
            raise HTTPException(500, str(e))

    # ============ U6: step-up action endpoints ============

    @app.get("/api/actions/nonce")
    async def action_nonce():
        """Issue a single-use, short-lived confirmation nonce for a step-up action.

        The UI must pair this with an explicit 'CONFIRM' acknowledgement. The nonce is
        consumed on first use and expires after ACTION_NONCE_TTL seconds.
        """
        nonce = _new_action_nonce()
        return {"nonce": nonce, "expires_in": ACTION_NONCE_TTL}

    @app.post("/api/actions/freeze")
    async def action_freeze(payload: dict):
        _require_stepup(payload)
        import daemon.killswitch as ks
        return {"ok": True, "message": ks.freeze()}

    @app.post("/api/actions/liftfreeze")
    async def action_liftfreeze(payload: dict):
        _require_stepup(payload)
        import daemon.killswitch as ks
        return {"ok": True, "message": ks.lift_freeze(stepup=True)}

    @app.post("/api/actions/revert")
    async def action_revert(payload: dict):
        _require_stepup(payload)
        import daemon.killswitch as ks
        from . import db
        repo = str(payload.get("repo") or "").strip()
        sha = str(payload.get("sha") or "").strip()
        if bool(repo) != bool(sha):
            raise HTTPException(400, "provide both repo and sha, or neither for last")
        conn = db.open_db()
        message = ks.revert_sha(conn, repo, sha) if repo else ks.revert_last(conn)
        return {"ok": message.startswith("reverted "), "message": message}

    from fastapi.responses import RedirectResponse

    @app.get("/")
    async def root():
        return RedirectResponse(url="/shell/")

    # ============ Collider-specific endpoints ============
    
    @app.get("/api/collider/state")
    async def get_collider_state():
        """Get full Collider state snapshot (runs, stations, totals, needs-you)."""
        event_stream = get_event_stream()
        if not event_stream:
            raise HTTPException(503, "Event stream not initialized")
        
        # Build Collider-specific state
        state = narad_app.state
        runs = await state.get_runs(limit=50)
        events = await state.get_events(limit=100)
        stations, totals = collider_metrics(runs)
        
        # Get needs-you items
        needs_you = []
        try:
            import daemon.needsyou as ny
            waiting = ny.get_waiting()
            needs_you = [
                {
                    "id": r["id"],
                    "repo": r["repo"],
                    "card": r["card"],
                    "sha": r["sha"][:8],
                    "tier": r["tier"],
                    "action": r["action"],
                    "created": r["created"],
                    "state": r["state"]
                } for r in waiting
            ]
        except Exception:
            pass
        
        # Get station counts from runs
        for r in runs:
            # Map run status to station
            if r.status == "running":
                # Approximate station based on run progress
                pass
        
        # For now, return basic structure
        return {
            "runs": [
                {
                    "id": r.id,
                    "app_name": r.app_name,
                    "environment": r.environment,
                    "status": r.status,
                    "outcome": r.outcome,
                    "started_at": r.started_at.isoformat() if r.started_at else None,
                    "finished_at": r.finished_at.isoformat() if r.finished_at else None,
                    "details": r.details,
                    "plugin_results": r.plugin_results,
                }
                for r in runs
            ],
            "events": [
                {
                    "timestamp": e.timestamp.isoformat(),
                    "level": e.level,
                    "source": e.source,
                    "message": e.message,
                    "details": e.details,
                    "run_id": e.run_id,
                }
                for e in events
            ],
            "needs_you": needs_you,
            "station_counts": stations,
            "totals": totals,
            "awaiting": 0,
            "frozen": False,
            "sequence": 0,
            "ts": datetime.now(UTC).timestamp(),
        }

    @app.get("/api/collider/stream")
    async def collider_stream_state(
        last_seq: int = Query(0, description="Last sequence number received"),
        types: str | None = Query(None, description="Comma-separated event types to filter")
    ):
        """Typed Server-Sent Events stream for Collider.
        
        Query params:
        - last_seq: Only send events with sequence > last_seq (for reconnection)
        - types: Comma-separated event types to filter (e.g., "run_spawned,run_advanced,check_watch_update")
        """
        event_stream = get_event_stream()
        if not event_stream:
            raise HTTPException(503, "Event stream not initialized")
        
        # Parse type filter
        type_filter = None
        if types:
            try:
                type_filter = {EventType(t.strip()) for t in types.split(",")}
            except ValueError:
                pass  # Invalid types ignored
        
        queue = event_stream.subscribe()
        
        async def event_generator() -> AsyncGenerator[str, None]:
            try:
                # Send initial snapshot if requested (last_seq == 0)
                if last_seq == 0:
                    # We'll send a basic snapshot first
                    pass
                
                while True:
                    try:
                        event = await asyncio.wait_for(queue.get(), timeout=event_stream._heartbeat_interval)
                        
                        # Filter by type
                        if type_filter and event.type not in type_filter:
                            continue
                        
                        # Filter by sequence
                        if event.sequence <= last_seq:
                            continue
                        
                        yield event.to_sse()
                    except TimeoutError:
                        # Heartbeat
                        yield "retry: 3000\n\n"
            except asyncio.CancelledError:
                pass
            finally:
                event_stream.unsubscribe(queue)
        
        return StreamingResponse(
            event_generator(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            }
        )

    @app.post("/api/collider/run-spawned")
    async def collider_run_spawned(run_data: dict):
        """Internal endpoint for orchestrator to emit run_spawned event."""
        event_stream = get_event_stream()
        if not event_stream:
            raise HTTPException(503, "Event stream not initialized")
        
        event = StreamEvent(
            type=EventType.RUN_SPAWNED,
            payload=run_data,
            sequence=event_stream._next_seq()
        )
        await event_stream.publish(event)
        return {"ok": True}

    @app.post("/api/collider/run-advanced")
    async def collider_run_advanced(run_data: dict):
        """Internal endpoint for orchestrator to emit run_advanced event."""
        event_stream = get_event_stream()
        if not event_stream:
            raise HTTPException(503, "Event stream not initialized")
        
        event = StreamEvent(
            type=EventType.RUN_ADVANCED,
            payload=run_data,
            sequence=event_stream._next_seq()
        )
        await event_stream.publish(event)
        return {"ok": True}

    @app.post("/api/collider/run-completed")
    async def collider_run_completed(run_data: dict):
        """Internal endpoint for orchestrator to emit run_completed event."""
        event_stream = get_event_stream()
        if not event_stream:
            raise HTTPException(503, "Event stream not initialized")
        
        event = StreamEvent(
            type=EventType.RUN_COMPLETED,
            payload=run_data,
            sequence=event_stream._next_seq()
        )
        await event_stream.publish(event)
        return {"ok": True}

    @app.post("/api/collider/check-watch-update")
    async def collider_check_watch_update(watch_data: dict):
        """Internal endpoint for checkwatcher to emit check_watch_update event."""
        event_stream = get_event_stream()
        if not event_stream:
            raise HTTPException(503, "Event stream not initialized")
        
        event = StreamEvent(
            type=EventType.CHECK_WATCH_UPDATE,
            payload=watch_data,
            sequence=event_stream._next_seq()
        )
        await event_stream.publish(event)
        return {"ok": True}

    @app.post("/api/collider/dryrun-mark")
    async def collider_dryrun_mark(mark_data: dict):
        """Internal endpoint for dryrun qualifier to emit dryrun_mark event."""
        event_stream = get_event_stream()
        if not event_stream:
            raise HTTPException(503, "Event stream not initialized")
        
        event = StreamEvent(
            type=EventType.DRYRUN_MARK,
            payload=mark_data,
            sequence=event_stream._next_seq()
        )
        await event_stream.publish(event)
        return {"ok": True}

    @app.post("/api/collider/station-counts")
    async def collider_station_counts(counts_data: dict):
        """Internal endpoint for orchestrator to emit station_counts event."""
        event_stream = get_event_stream()
        if not event_stream:
            raise HTTPException(503, "Event stream not initialized")
        
        event = StreamEvent(
            type=EventType.STATION_COUNTS,
            payload=counts_data,
            sequence=event_stream._next_seq()
        )
        await event_stream.publish(event)
        return {"ok": True}

    @app.post("/api/collider/totals-update")
    async def collider_totals_update(totals_data: dict):
        """Internal endpoint for orchestrator to emit totals_update event."""
        event_stream = get_event_stream()
        if not event_stream:
            raise HTTPException(503, "Event stream not initialized")
        
        event = StreamEvent(
            type=EventType.TOTALS_UPDATE,
            payload=totals_data,
            sequence=event_stream._next_seq()
        )
        await event_stream.publish(event)
        return {"ok": True}

    @app.post("/api/v1/notifications/state-change", response_model=StateChangeResponse)
    async def api_state_change(payload: StateChange):
        """Receive state change reports from VM health probes.
        
        This endpoint receives state change notifications from external health probes
        running on VMs. It stores the state change in D1 database and creates a
        notification for the dashboard.
        """
        from .db import open_db
        import uuid
        import json
        
        try:
            conn = open_db()
            
            # Create state_changes table if not exists
            conn.execute("""
                CREATE TABLE IF NOT EXISTS state_changes (
                    id TEXT PRIMARY KEY,
                    source TEXT NOT NULL,
                    component TEXT NOT NULL,
                    previous_state TEXT NOT NULL,
                    current_state TEXT NOT NULL,
                    timestamp TEXT NOT NULL,
                    details TEXT,
                    metadata TEXT,
                    created_at TEXT NOT NULL
                )
            """)
            conn.execute("CREATE INDEX IF NOT EXISTS idx_state_changes_component ON state_changes(component)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_state_changes_timestamp ON state_changes(timestamp)")
            
            # Store state change in database
            notification_id = str(uuid.uuid4())[:8]
            conn.execute("""
                INSERT INTO state_changes (id, source, component, previous_state, current_state, timestamp, details, metadata, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                notification_id,
                payload.source,
                payload.component,
                payload.previous_state,
                payload.current_state,
                payload.timestamp,
                json.dumps(payload.details) if payload.details else None,
                json.dumps(payload.metadata) if payload.metadata else None,
                datetime.now(UTC).isoformat()
            ))
            conn.commit()
            
            # Create notification event for real-time updates
            event_stream = get_event_stream()
            if event_stream:
                event = StreamEvent(
                    type=EventType.HEALTH,
                    payload={
                        "component": payload.component,
                        "status": payload.current_state,
                        "details": {
                            "source": payload.source,
                            "previous_state": payload.previous_state,
                            "current_state": payload.current_state,
                            "timestamp": payload.timestamp,
                            "details": payload.details,
                            "metadata": payload.metadata
                        }
                    },
                    sequence=event_stream._next_seq()
                )
                await event_stream.publish(event)
            
            # Also emit a custom state change event
            if event_stream:
                event = StreamEvent(
                    type=EventType.STATE,
                    payload={
                        "state_change": {
                            "id": notification_id,
                            "source": payload.source,
                            "component": payload.component,
                            "previous_state": payload.previous_state,
                            "current_state": payload.current_state,
                            "timestamp": payload.timestamp,
                            "details": payload.details
                        }
                    },
                    sequence=event_stream._next_seq()
                )
                await event_stream.publish(event)
            
            return StateChangeResponse(
                ok=True,
                notification_id=notification_id,
                message=f"State change recorded for {payload.component}: {payload.previous_state} -> {payload.current_state}"
            )
        except Exception as e:
            logger.error(f"Failed to record state change: {e}")
            raise HTTPException(500, f"Failed to record state change: {str(e)}")

    from fastapi.responses import RedirectResponse

    @app.get("/")
    async def root():
        return RedirectResponse(url="/shell/")


    # ============ Roving Executor endpoints (KAN-52) ============

    class ClaimRequest(BaseModel):
        executor_id: str
        run_id: int

    class ClaimResponse(BaseModel):
        ok: bool
        claim_id: int | None = None
        executor_id: str | None = None
        run_id: int | None = None
        claimed_at: float | None = None
        error: str | None = None

    @app.post("/api/claim", response_model=ClaimResponse)
    async def api_claim(payload: ClaimRequest):
        """Claim a task for a roving executor.
        
        An executor (e.g., vishwakarma, darpan) claims a run/task to work on.
        Returns the claim record or an error if already claimed.
        """
        from .db import open_db, claim_task
        
        conn = open_db()
        result = claim_task(conn, payload.executor_id, payload.run_id)
        return ClaimResponse(**result)

    class ReportRequest(BaseModel):
        executor_id: str
        run_id: int
        outcome: str  # ok, failed, error
        report: str = ""

    class ReportResponse(BaseModel):
        ok: bool
        claim_id: int | None = None
        reported_at: float | None = None
        error: str | None = None

    @app.post("/api/report", response_model=ReportResponse)
    async def api_report(payload: ReportRequest):
        """Report the result of a claimed task.
        
        An executor reports the outcome of a task it claimed.
        Updates both the claim record and the run record.
        """
        from .db import open_db, report_task
        
        conn = open_db()
        result = report_task(conn, payload.executor_id, payload.run_id, payload.outcome, payload.report)
        return ReportResponse(**result)

    @app.get("/api/claims/pending")
    async def api_pending_claims():
        """Get all pending (unreported) claims."""
        from .db import open_db, get_pending_claims
        
        conn = open_db()
        claims = get_pending_claims(conn)
        return {
            "claims": [
                {
                    "claim_id": c["id"],
                    "executor_id": c["executor_id"],
                    "run_id": c["run_id"],
                    "title": c["title"],
                    "repo": c["repo"],
                    "claimed_at": c["claimed_at"]
                }
                for c in claims
            ]
        }

    @app.get("/api/claims/executor/{executor_id}")
    async def api_executor_claims(executor_id: str):
        """Get all claims for a specific executor."""
        from .db import open_db, get_executor_claims
        
        conn = open_db()
        claims = get_executor_claims(conn, executor_id)
        return {
            "claims": [
                {
                    "claim_id": c["id"],
                    "executor_id": c["executor_id"],
                    "run_id": c["run_id"],
                    "claimed_at": c["claimed_at"],
                    "reported_at": c["reported_at"],
                    "outcome": c["outcome"],
                    "report": c["report"]
                }
                for c in claims
            ]
        }


    return app


def get_dashboard_html() -> str:
    return """<!doctype html><html><head><title>Narad Dashboard</title></head><body><h1>Narad Dashboard</h1><p>Dashboard loading...</p></body></html>"""


# Imports
import asyncio
import os
from datetime import datetime
from enum import Enum
from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel, Field
