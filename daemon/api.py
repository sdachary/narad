"""
FastAPI application for Narad.
"""
from fastapi import FastAPI, HTTPException
from fastapi.responses import HTMLResponse, StreamingResponse
from typing import List, Optional
from datetime import datetime

from .state import StateManager, Run, Event

def create_webui_app(narad_app) -> FastAPI:
    """Create FastAPI application with all routes."""
    app = FastAPI(title="Narad Dashboard", version="2.0.0")
    app.state.narad = narad_app

    @app.get("/health")
    async def health():
        return {"status": "healthy", "timestamp": datetime.utcnow().isoformat()}

    @app.get("/api/healthz")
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
            "ts": datetime.utcnow().timestamp(),
            "cycle": {"last": 0, "count": 0},
        }

    @app.get("/api/stream")
    async def stream_state():
        async def event_generator():
            import asyncio
            yield f"event: state\ndata: {StateManager.format_sse(narad_app.state)}\n\n"
            while True:
                await asyncio.sleep(1)
                yield f"retry: 3000\n\n"
        
        return StreamingResponse(
            event_generator(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            }
        )

    @app.get("/api/runs")
    async def get_runs(app_name: str = None, environment: str = None, status: str = None, limit: int = 50, offset: int = 0):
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

    @app.get("/api/events")
    async def get_events(level: str = None, source: str = None, limit: int = 100):
        state = narad_app.state
        events = await state.get_events(level=level, source=source, limit=limit)
        return {"events": [{"timestamp": e.timestamp.isoformat(), "level": e.level, "source": e.source, "message": e.message, "details": e.details, "run_id": e.run_id} for e in events], "total": len(events)}

    @app.get("/")
    async def root():
        return HTMLResponse(content=get_dashboard_html())

    return app


def get_dashboard_html() -> str:
    return """<!doctype html><html><head><title>Narad Dashboard</title></head><body><h1>Narad Dashboard</h1><p>Dashboard loading...</p></body></html>"""
