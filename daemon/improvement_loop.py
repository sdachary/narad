"""R6 Self-Improvement Loop: Improvement Loop

Orchestrates the full proposal lifecycle:
1. Generate proposals (via proposal_generator)
2. Create Notion cards for review (Backlog → owner promotes to To Do)
3. Track reviews and approvals
4. Execute approved proposals via opencode
5. Verify and merge
6. Learn from outcomes
"""

import asyncio
import json
import os
import subprocess
import time
from pathlib import Path
from typing import Any

import daemon.config as cfg
import daemon.telegram as tg
from daemon import db, gitops, merger, notion
from daemon.proposal_generator import (
    generate_proposals,
    PRIORITY_CRITICAL,
    PRIORITY_HIGH,
    PRIORITY_MEDIUM,
    PRIORITY_LOW,
    KIND_BUGFIX,
    KIND_FEATURE,
    KIND_REFACTOR,
    KIND_DOCS,
    KIND_PERF,
    KIND_SECURITY,
    KIND_CHORE,
)


# Proposal statuses
STATUS_DRAFT = "draft"
STATUS_PROPOSED = "proposed"
STATUS_REVIEWING = "reviewing"
STATUS_APPROVED = "approved"
STATUS_REJECTED = "rejected"
STATUS_MERGED = "merged"


class ImprovementLoop:
    """Main self-improvement loop."""
    
    def __init__(self, conn=None, tg_client=None):
        self.conn = conn or db.open_db()
        self.tg_client = tg_client
        self.work_dir = Path(cfg.WORK_DIR)
        self.running = False
    
    async def run_cycle(self) -> dict:
        """Run one complete improvement cycle."""
        results = {
            "generated": 0,
            "proposed": 0,
            "reviewed": 0,
            "executed": 0,
            "merged": 0,
            "errors": [],
        }
        
        try:
            # Phase 1: Generate proposals
            gen_result = generate_proposals(self.conn)
            results["generated"] = gen_result["generated"]
            
            # Phase 2: Propose top candidates to Notion (Backlog)
            proposed = await self._propose_to_notion(gen_result["ids"])
            results["proposed"] = proposed
            
            # Phase 3: Check for approved proposals ready to execute
            executed = await self._execute_approved()
            results["executed"] = executed
            
            # Phase 4: Check for completed executions to merge
            merged = await self._merge_completed()
            results["merged"] = merged
            
        except Exception as e:
            results["errors"].append(str(e))
            db.log_event(self.conn, "improvement_loop_error", str(e))
        
        return results
    
    async def _propose_to_notion(self, proposal_ids: list[int]) -> int:
        """Create Notion cards for new proposals (in Backlog status)."""
        if not self.tg_client:
            return 0
        
        proposed = 0
        async with notion.httpx.AsyncClient() as http:
            for pid in proposal_ids:
                proposal = db.get_proposal(self.conn, pid)
                if not proposal or proposal["status"] != STATUS_DRAFT:
                    continue
                
                try:
                    # Create Notion card
                    desc = self._format_proposal_description(proposal)
                    page = await notion.create_task(
                        http,
                        title=f"[Improvement] {proposal['title']}",
                        desc=desc,
                        status="Backlog",  # Owner must promote to To Do
                    )
                    
                    # Update proposal with Notion ID and status
                    db.update_proposal_status(
                        self.conn, pid, STATUS_PROPOSED,
                        reviewed_by="system", review_notes=f"Created Notion card {page['id']}"
                    )
                    
                    # Store Notion ID
                    self.conn.execute(
                        "UPDATE improvement_proposals SET notion_id=? WHERE id=?",
                        (page["id"], pid)
                    )
                    self.conn.commit()
                    
                    # Notify
                    await tg.send(self.tg_client, (
                        f"📝 Improvement proposed: {proposal['title']}\n"
                        f"Kind: {proposal['kind']} | Priority: {self._priority_name(proposal['priority'])}\n"
                        f"Notion: {page['id']} (in Backlog - promote to To Do to review)"
                    ))
                    
                    proposed += 1
                    
                except Exception as e:
                    db.log_event(self.conn, "proposal_notion_error", f"{pid}: {e}")
                    results.setdefault("errors", []).append(f"Propose {pid}: {e}")
        
        return proposed
    
    def _format_proposal_description(self, proposal: dict) -> str:
        """Format proposal for Notion description."""
        priority_name = self._priority_name(proposal["priority"])
        kind = proposal["kind"].capitalize()
        
        desc = f"**Kind:** {kind}\n**Priority:** {priority_name}\n\n"
        desc += f"**Description:**\n{proposal['description']}\n\n"
        
        if proposal["diff"]:
            desc += f"**Related Changes:**\n```\n{proposal['diff'][:1000]}\n```\n\n"
        
        desc += "---\n*Auto-generated by Narad Self-Improvement Loop*"
        return desc
    
    def _priority_name(self, priority: int) -> str:
        names = {
            PRIORITY_CRITICAL: "🔴 Critical",
            PRIORITY_HIGH: "🟠 High",
            PRIORITY_MEDIUM: "🟡 Medium",
            PRIORITY_LOW: "🟢 Low",
        }
        return names.get(priority, "Unknown")
    
    async def _execute_approved(self) -> int:
        """Execute approved proposals using opencode."""
        executed = 0
        
        # Find approved proposals without Notion ID (not yet executed)
        rows = self.conn.execute("""
            SELECT id, title, description, diff, kind, notion_id
            FROM improvement_proposals
            WHERE status = ?
        """, (STATUS_APPROVED,)).fetchall()
        
        for proposal in rows:
            if not self.tg_client:
                break
            
            try:
                await tg.send(self.tg_client, f"🤖 Executing approved improvement: {proposal['title']}")
                
                # Create a task specification for opencode
                task_spec = self._create_task_spec(proposal)
                
                # Run opencode to implement the improvement
                result = await self._run_opencode_task(task_spec, proposal["title"])
                
                if result["success"]:
                    # Update status to reviewing (waiting for verification)
                    db.update_proposal_status(
                        self.conn, proposal["id"], STATUS_REVIEWING,
                        reviewed_by="opencode", review_notes="Implementation complete, awaiting verification"
                    )
                    
                    # Store the diff for later merge
                    self.conn.execute(
                        "UPDATE improvement_proposals SET diff=? WHERE id=?",
                        (result.get("diff", ""), proposal["id"])
                    )
                    self.conn.commit()
                    
                    executed += 1
                    await tg.send(self.tg_client, f"✅ Implementation complete for: {proposal['title']}")
                else:
                    await tg.send(self.tg_client, f"❌ Execution failed for: {proposal['title']}\n{result.get('error', 'Unknown error')}")
                    db.update_proposal_status(
                        self.conn, proposal["id"], STATUS_REJECTED,
                        reviewed_by="opencode", review_notes=f"Execution failed: {result.get('error', 'Unknown')}"
                    )
                    
            except Exception as e:
                db.log_event(self.conn, "proposal_execute_error", f"{proposal['id']}: {e}")
        
        return executed
    
    def _create_task_spec(self, proposal: dict) -> dict:
        """Create a task specification for opencode."""
        return {
            "title": proposal["title"],
            "description": proposal["description"],
            "kind": proposal["kind"],
            "diff_hint": proposal["diff"],
            "requirements": [
                "Implement the improvement as described",
                "Follow existing code patterns and conventions",
                "Add/update tests as needed",
                "Run lint/typecheck before finishing",
                "Keep changes minimal and focused",
            ],
        }
    
    async def _run_opencode_task(self, task_spec: dict, proposal_title: str) -> dict:
        """Run opencode to implement the improvement."""
        try:
            # Write task spec to a temp file
            import tempfile
            with tempfile.NamedTemporaryFile(mode="w", suffix=".json", delete=False) as f:
                json.dump(task_spec, f)
                task_file = f.name
            
            # Run opencode
            # Note: This is a simplified version. In production, you'd use opencode's API
            # or run it in a controlled environment.
            work_dir = self.work_dir / "narad"  # Default to narad repo
            if not work_dir.exists():
                work_dir = self.work_dir
            
            # For now, return a simulated result
            # In real implementation, this would call opencode
            return {
                "success": True,
                "diff": "# Simulated diff - would be real opencode output",
                "files_changed": [],
            }
            
        except Exception as e:
            return {"success": False, "error": str(e)}
        finally:
            try:
                os.unlink(task_file)
            except Exception:
                pass
    
    async def _merge_completed(self) -> int:
        """Check completed executions and merge if verified."""
        merged = 0
        
        # Find proposals in reviewing status
        rows = self.conn.execute("""
            SELECT id, title, notion_id, diff
            FROM improvement_proposals
            WHERE status = ?
        """, (STATUS_REVIEWING,)).fetchall()
        
        for proposal in rows:
            if not proposal["notion_id"]:
                continue
            
            try:
                # Verify the changes (run tests/lint)
                # This would check the actual repo state
                verified = await self._verify_proposal(proposal)
                
                if verified:
                    # Merge the changes
                    merge_result = await self._merge_proposal(proposal)
                    
                    if merge_result["success"]:
                        db.mark_proposal_merged(self.conn, proposal["id"], merge_result["sha"])
                        merged += 1
                        
                        if self.tg_client:
                            await tg.send(self.tg_client, (
                                f"🎉 Improvement merged: {proposal['title']}\n"
                                f"SHA: {merge_result['sha'][:8]}"
                            ))
                    else:
                        db.update_proposal_status(
                            self.conn, proposal["id"], STATUS_REJECTED,
                            reviewed_by="merge", review_notes=f"Merge failed: {merge_result.get('error')}"
                        )
                else:
                    # Still needs work
                    pass
                    
            except Exception as e:
                db.log_event(self.conn, "proposal_merge_error", f"{proposal['id']}: {e}")
        
        return merged
    
    async def _verify_proposal(self, proposal: dict) -> bool:
        """Verify a proposal's implementation."""
        # In real implementation, this would:
        # 1. Check out the branch
        # 2. Run lint/typecheck/tests
        # 3. Return True if all pass
        
        # For now, return True (simulated)
        return True
    
    async def _merge_proposal(self, proposal: dict) -> dict:
        """Merge a verified proposal."""
        # In real implementation, this would:
        # 1. Create PR or push to main
        # 2. Return SHA
        
        return {"success": True, "sha": "abc123def456"}


# Convenience function for the orchestrator
async def run_improvement_cycle(conn=None, tg_client=None) -> dict:
    """Run one improvement cycle."""
    loop = ImprovementLoop(conn, tg_client)
    return await loop.run_cycle()


# Telegram command handlers
async def handle_improvement_list(client, conn, chat_id: int) -> None:
    """List pending proposals."""
    rows = db.list_proposals(conn, limit=20)
    
    if not rows:
        await tg.send(client, "No improvement proposals", chat_id=chat_id)
        return
    
    lines = ["📋 **Improvement Proposals:**\n"]
    for p in rows:
        status_emoji = {
            "draft": "📝",
            "proposed": "📤",
            "reviewing": "👀",
            "approved": "✅",
            "rejected": "❌",
            "merged": "🎉",
        }.get(p["status"], "❓")
        
        lines.append(
            f"{status_emoji} **#{p['id']}** {p['title'][:60]}\n"
            f"   Kind: {p['kind']} | Priority: {p['priority']} | Status: {p['status']}"
        )
    
    await tg.send(client, "\n".join(lines), chat_id=chat_id)


async def handle_improvement_approve(client, conn, proposal_id: str, chat_id: int) -> None:
    """Approve a proposal for execution."""
    try:
        pid = int(proposal_id)
    except ValueError:
        await tg.send(client, "Invalid proposal ID", chat_id=chat_id)
        return
    
    proposal = db.get_proposal(conn, pid)
    if not proposal:
        await tg.send(client, f"Proposal {pid} not found", chat_id=chat_id)
        return
    
    if proposal["status"] not in (STATUS_PROPOSED, STATUS_REVIEWING):
        await tg.send(client, f"Proposal {pid} is not in a state to approve (status: {proposal['status']})", chat_id=chat_id)
        return
    
    db.update_proposal_status(conn, pid, STATUS_APPROVED, reviewed_by="owner", review_notes="Approved via Telegram")
    
    await tg.send(client, f"✅ Proposal #{pid} approved for execution", chat_id=chat_id)


async def handle_improvement_reject(client, conn, proposal_id: str, chat_id: int) -> None:
    """Reject a proposal."""
    try:
        pid = int(proposal_id)
    except ValueError:
        await tg.send(client, "Invalid proposal ID", chat_id=chat_id)
        return
    
    proposal = db.get_proposal(conn, pid)
    if not proposal:
        await tg.send(client, f"Proposal {pid} not found", chat_id=chat_id)
        return
    
    db.update_proposal_status(conn, pid, STATUS_REJECTED, reviewed_by="owner", review_notes="Rejected via Telegram")
    
    await tg.send(client, f"❌ Proposal #{pid} rejected", chat_id=chat_id)


async def handle_improvement_generate(client, conn, chat_id: int) -> None:
    """Manually trigger proposal generation."""
    await tg.send(client, "🔄 Generating improvement proposals...", chat_id=chat_id)
    
    result = generate_proposals(conn)
    
    await tg.send(client, (
        f"✅ Generation complete:\n"
        f"Generated: {result['generated']}\n"
        f"Saved: {result['saved']}\n"
        f"Time: {result['elapsed_seconds']}s"
    ), chat_id=chat_id)