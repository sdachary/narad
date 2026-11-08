#!/usr/bin/env python3
"""
Narad Dashboard - Textual TUI
A terminal-based dashboard for monitoring Narad runs and events.
"""

import asyncio
import httpx
import json
from datetime import datetime
from textual.app import App, ComposeResult
from textual.containers import Container, Horizontal, Vertical, ScrollableContainer
from textual.widgets import (
    Header, Footer, DataTable, Static, Label, Button, 
    ProgressBar, Sparkline, RichLog, TabbedContent, TabPane
)
from textual.reactive import reactive
from textual.timer import Timer
from textual.binding import Binding
from textual.widgets.data_table import RowKey
from rich.text import Text
from rich.style import Style
from rich.table import Table
from rich.panel import Panel
from rich.align import Align
from rich.console import Group
from typing import Optional, Dict, List, Any
import json


class DashboardApp(App):
    """Main Narad Dashboard TUI Application."""
    
    CSS = """
    Screen {
        background: #0f1412;
    }
    
    Header {
        background: #141a17;
        border-bottom: solid #232b26;
        color: #e8e3d8;
    }
    
    Footer {
        background: #141a17;
        border-top: solid #232b26;
        color: #9aa69a;
    }
    
    DataTable {
        background: #0f1412;
        color: #e8e3d8;
    }
    
    DataTable > .datatable--header {
        background: #141a17;
        color: #d9a441;
        text-style: bold;
    }
    
    DataTable > .datatable--cursor {
        background: #d9a441;
        color: #0f1412;
    }
    
    .pane {
        background: #141a17;
        border: solid #232b26;
        padding: 1;
    }
    
    .status-panel {
        background: #141a17;
        border: solid #232b26;
        padding: 1 2;
        height: 3;
    }
    
    .run-panel {
        background: #141a17;
        border: solid #232b26;
        padding: 1;
        margin: 1 0;
    }
    
    .run-panel.expanded {
        border: solid #d9a441;
    }
    
    Button {
        background: #141a17;
        color: #e8e3d8;
        border: solid #232b26;
    }
    
    Button:hover {
        background: #d9a441;
        color: #0f1412;
    }
    
    Button:focus {
        border: solid #d9a441;
    }
    
    .title {
        color: #d9a441;
        text-style: bold;
    }
    
    .subtitle {
        color: #9aa69a;
    }
    
    .ok { color: #7fb591; }
    .error { color: #c96a6a; }
    .running { color: #d9a441; }
    .planned { color: #7fa7c9; }
    .blocked { color: orange; }
    .idle { color: #6d7a6e; }
    .paused { color: #d9a441; }
    
    TabbedContent {
        background: #0f1412;
    }
    
    TabPane {
        background: #0f1412;
    }
    
    .datatable--even-row {
        background: #141a17;
    }
    
    .datatable--odd-row {
        background: #0f1412;
    }
    
    .status-running { color: #d9a441; }
    .status-idle { color: #6d7a6e; }
    .status-paused { color: #d9a441; }
    .status-working { color: #d9a441; }
    .status-ok { color: #7fb591; }
    .status-error { color: #c96a6a; }
    .status-planned { color: #7fa7c9; }
    .status-blocked { color: orange; }
    .status-active { color: #7fb591; }
    .status-in-progress { color: #d9a441; }
    .status-unknown { color: #6d7a6e; }
    """
    
    BINDINGS = [
        Binding("q", "quit", "Quit", show=True),
        Binding("r", "refresh", "Refresh", show=True),
        Binding("enter", "toggle_expand", "Expand/Collapse", show=True),
        Binding("1", "tab_runs", "Runs", show=True),
        Binding("2", "tab_events", "Events", show=True),
        Binding("3", "tab_status", "Status", show=True),
        Binding("s", "toggle_sse", "SSE Stream", show=True),
    ]
    
    TITLE = "Narad Dashboard"
    SUB_TITLE = "Run & Event Monitor"
    
    # Reactive state
    runs: reactive[List[Dict]] = reactive([])
    events: reactive[List[Dict]] = reactive([])
    state: reactive[Dict] = reactive({})
    sse_connected: reactive[bool] = reactive(False)
    selected_run_id: reactive[Optional[int]] = reactive(None)
    last_update: reactive[str] = reactive("Never")
    poll_interval: reactive[int] = reactive(5)
    auto_refresh: reactive[bool] = reactive(True)
    
    def __init__(self):
        super().__init__()
        self.http_client: Optional[httpx.AsyncClient] = None
        self.sse_task: Optional[asyncio.Task] = None
        self.selected_row_key: Optional[RowKey] = None
    
    def compose(self) -> ComposeResult:
        yield Header()
        
        with TabbedContent(initial="runs"):
            with TabPane("Runs", id="runs"):
                yield DataTable(id="runs_table", cursor_type="row", zebra_stripes=True)
            
            with TabPane("Events", id="events"):
                yield DataTable(id="events_table", cursor_type="row", zebra_stripes=True)
            
            with TabPane("Status", id="status"):
                with Container(classes="status-panel"):
                    yield Static(id="status_summary")
                with Container(classes="pane"):
                    yield Static(id="status_detail")
        
        yield Footer()
    
    async def on_mount(self) -> None:
        """Initialize the app."""
        # Setup data tables
        runs_table = self.query_one("#runs_table", DataTable)
        runs_table.add_columns("ID", "Title", "Status", "Outcome", "Started", "Duration")
        runs_table.cursor_type = "row"
        runs_table.zebra_stripes = True
        
        events_table = self.query_one("#events_table", DataTable)
        events_table.add_columns("Time", "Kind", "Text")
        events_table.cursor_type = "row"
        events_table.zebra_stripes = True
        
        # Initialize HTTP client
        self.http_client = httpx.AsyncClient(timeout=30.0, follow_redirects=True)
        
        # Initial load
        await self.refresh_data()
        
        # Start auto-refresh timer
        self.set_interval(self.poll_interval, self.refresh_data)
        
        # Start SSE connection
        self.sse_task = asyncio.create_task(self.sse_listener())
    
    async def on_unmount(self) -> None:
        """Cleanup on exit."""
        if self.sse_task:
            self.sse_task.cancel()
            try:
                await self.sse_task
            except asyncio.CancelledError:
                pass
        if self.http_client:
            await self.http_client.aclose()
    
    async def refresh_data(self) -> None:
        """Fetch latest data from API."""
        if not self.http_client:
            return
        
        try:
            # Fetch state
            resp = await self.http_client.get("https://sse.vayalabs.in/api/state")
            resp.raise_for_status()
            data = resp.json()
            
            self.runs = data.get("runs", [])
            self.events = data.get("events", [])
            self.state = {
                "paused": data.get("paused", False),
                "poll_seconds": data.get("poll_seconds", 5),
                "ts": data.get("ts", 0),
            }
            
            # Update tables
            self.update_runs_table()
            self.update_events_table()
            self.update_status_panel()
            
            self.last_update = datetime.now().strftime("%H:%M:%S")
            
        except Exception as e:
            self.notify(f"Error fetching data: {e}", severity="error")
    
    def update_runs_table(self) -> None:
        """Update the runs data table."""
        table = self.query_one("#runs_table", DataTable)
        table.clear()
        
        for run in self.runs:
            run_id = run.get("id", "?")
            title = run.get("title", "No title")[:50]
            status = run.get("status_in", "unknown")
            outcome = run.get("outcome") or "running"
            started = run.get("started")
            finished = run.get("finished")
            
            # Format timestamps
            def fmt_ts(ts):
                if not ts:
                    return "N/A"
                try:
                    dt = datetime.fromtimestamp(ts)
                    return dt.strftime("%m-%d %H:%M")
                except:
                    return str(ts)
            
            # Duration
            duration = ""
            if started and finished:
                duration = f"{int(finished - started)}s"
            elif started:
                duration = f"+{int(datetime.now().timestamp() - started)}s"
            
            # Status color class
            status_class = status.lower().replace(" ", "-")
            
            table.add_row(
                str(run_id),
                title[:45],
                f"[{status_class}]{status}[/{status_class}]",
                f"[{'ok' if outcome == 'ok' else 'error' if outcome == 'error' else 'running'}]{outcome}[/]",
                fmt_ts(started),
                duration,
                key=str(run_id),
            )
    
    def update_events_table(self) -> None:
        """Update the events data table."""
        table = self.query_one("#events_table", DataTable)
        table.clear()
        
        for event in self.events[:100]:  # Show latest 100
            ts = event.get("ts", 0)
            kind = event.get("kind", "?")
            text = event.get("text", "")[:80]
            
            if ts:
                time_str = datetime.fromtimestamp(ts).strftime("%H:%M:%S")
            else:
                time_str = "??:??:??"
            
            table.add_row(time_str, kind, text)
    
    def update_status_panel(self) -> None:
        """Update the status summary panel."""
        summary = self.query_one("#status_summary", Static)
        detail = self.query_one("#status_detail", Static)
        
        paused = self.state.get("paused", False)
        poll_sec = self.state.get("poll_seconds", 5)
        sse_status = "🟢 Connected" if self.sse_connected else "🔴 Disconnected"
        
        # Build summary
        total_runs = len(self.runs)
        active_runs = len([r for r in self.runs if not r.get("finished")])
        total_events = len(self.events)
        
        summary_text = Text.assemble(
            (f"Narad Dashboard  ", "bold cyan"),
            (f"| Last Update: {self.last_update}  ", "dim"),
            (f"| SSE: {sse_status}  ", "dim"),
            (f"| Poll: {self.poll_interval}s  ", "dim"),
            (f"| Auto: {'ON' if self.auto_refresh else 'OFF'}  ", "green" if self.auto_refresh else "red"),
        )
        
        detail_text = Text.assemble(
            (f"Total Runs: {total_runs}  ", "cyan"),
            (f"Active: {active_runs}  ", "green" if active_runs else "dim"),
            (f"Events: {total_events}  ", "blue"),
            (f"Paused: {'Yes' if paused else 'No'}  ", "yellow" if paused else "green"),
            (f"Poll Interval: {poll_sec}s  ", "dim"),
            (f"Auto-refresh: {'ON' if self.auto_refresh else 'OFF'}  ", "green" if self.auto_refresh else "red"),
        )
        
        summary.update(summary_text)
        detail.update(detail_text)
    
    async def sse_listener(self) -> None:
        """Listen to SSE stream for real-time updates."""
        while True:
            try:
                async with self.http_client.stream(
                    "GET", 
                    "https://sse.vayalabs.in/api/stream",
                    headers={"Accept": "text/event-stream"},
                ) as resp:
                    resp.raise_for_status()
                    self.sse_connected = True
                    self.update_status_panel()
                    
                    async for line in resp.aiter_lines():
                        if line.startswith("event: state"):
                            continue
                        elif line.startswith("data: "):
                            try:
                                data = json.loads(line[6:])
                                self.runs = data.get("runs", [])
                                self.events = data.get("events", [])
                                self.state = {
                                    "paused": data.get("paused", False),
                                    "poll_seconds": data.get("poll_seconds", 5),
                                    "ts": data.get("ts", 0),
                                }
                                # Update UI from SSE thread
                                self.call_from_thread(self.update_runs_table)
                                self.call_from_thread(self.update_events_table)
                                self.call_from_thread(self.update_status_panel)
                                self.last_update = datetime.now().strftime("%H:%M:%S")
                            except json.JSONDecodeError:
                                pass
                        elif line == "":
                            continue
            except Exception as e:
                self.sse_connected = False
                self.call_from_thread(self.update_status_panel)
                # Wait before reconnecting
                await asyncio.sleep(10)
    
    # Actions
    async def action_refresh(self) -> None:
        """Manual refresh."""
        await self.refresh_data()
        self.notify("Refreshed", timeout=1)
    
    def action_toggle_expand(self) -> None:
        """Toggle row expansion."""
        table = self.query_one("#runs_table", DataTable)
        if table.cursor_row is not None:
            self.notify("Use arrow keys to navigate, Enter for details", timeout=2)
    
    def action_toggle_sse(self) -> None:
        """Toggle SSE connection."""
        if self.sse_task:
            self.sse_task.cancel()
            self.sse_task = None
            self.sse_connected = False
        else:
            self.sse_task = asyncio.create_task(self.sse_listener())
        self.update_status_panel()
    
    async def action_tab_runs(self) -> None:
        self.query_one(TabbedContent).active = "runs"
    
    async def action_tab_events(self) -> None:
        self.query_one(TabbedContent).active = "events"
    
    async def action_tab_status(self) -> None:
        self.query_one(TabbedContent).active = "status"
    
    # Event handlers
    def on_data_table_row_selected(self, event: DataTable.RowSelected) -> None:
        """Handle row selection."""
        if event.data_table.id == "runs_table":
            self.selected_run_id = int(event.row_key.value)
            run = next((r for r in self.runs if r.get("id") == self.selected_run_id), None)
            if run:
                self.notify(f"Run #{self.selected_run_id}: {run.get('title', '')[:40]}", timeout=3)


def main():
    """Entry point."""
    app = DashboardApp()
    app.run()


if __name__ == "__main__":
    main()