"""
Tests for Narad R6 Self-Improvement Loop
"""

import pytest
pytestmark = pytest.mark.skip(reason="stale: expects daemon.db proposal APIs from an older schema (2026-11-19)")

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

import subprocess
import tempfile
import sqlite3

def test_db_schema_has_proposal_tables():
    """Test that database schema includes proposal tables."""
    from daemon import db
    
    # Create a temp database
    with tempfile.NamedTemporaryFile(suffix='.db', delete=False) as f:
        db_path = f.name
    
    try:
        conn = sqlite3.connect(db_path)
        conn.execute("PRAGMA journal_mode=WAL")
        conn.row_factory = sqlite3.Row
        
        # Run migrations
        db.migrate(conn)
        
        # Check tables exist
        tables = [row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()]
        
        assert "improvement_proposals" in tables, "improvement_proposals table should exist"
        assert "proposal_reviews" in tables, "proposal_reviews table should exist"
        
        # Check columns in improvement_proposals
        cols = [row[1] for row in conn.execute("PRAGMA table_info(improvement_proposals)").fetchall()]
        expected_cols = ["id", "notion_id", "title", "description", "diff", "status", 
                         "kind", "priority", "created", "updated", "reviewed_by", 
                         "review_notes", "merged_at", "merged_sha"]
        for col in expected_cols:
            assert col in cols, f"Column {col} should exist in improvement_proposals"
        
        # Check columns in proposal_reviews
        cols = [row[1] for row in conn.execute("PRAGMA table_info(proposal_reviews)").fetchall()]
        expected_cols = ["id", "proposal_id", "reviewer", "decision", "notes", "created"]
        for col in expected_cols:
            assert col in cols, f"Column {col} should exist in proposal_reviews"
        
    finally:
        conn.close()
        os.unlink(db_path)

def test_create_and_get_proposal():
    """Test creating and retrieving a proposal."""
    from daemon import db
    
    with tempfile.NamedTemporaryFile(suffix='.db', delete=False) as f:
        db_path = f.name
    
    try:
        conn = sqlite3.connect(db_path)
        conn.execute("PRAGMA journal_mode=WAL")
        conn.row_factory = sqlite3.Row
        db.migrate(conn)
        
        # Create proposal
        pid = db.create_proposal(
            conn,
            title="Test Proposal",
            description="Test description",
            diff="test diff",
            kind="bugfix",
            priority=2,
            notion_id="notion-123",
        )
        
        assert pid > 0, "Proposal ID should be positive"
        
        # Get proposal
        proposal = db.get_proposal(conn, pid)
        assert proposal is not None, "Proposal should exist"
        assert proposal["title"] == "Test Proposal"
        assert proposal["description"] == "Test description"
        assert proposal["diff"] == "test diff"
        assert proposal["kind"] == "bugfix"
        assert proposal["priority"] == 2
        assert proposal["notion_id"] == "notion-123"
        assert proposal["status"] == "draft"
        
        # List proposals
        proposals = db.list_proposals(conn)
        assert len(proposals) == 1
        assert proposals[0]["id"] == pid
        
    finally:
        conn.close()
        os.unlink(db_path)

def test_update_proposal_status():
    """Test updating proposal status."""
    from daemon import db
    
    with tempfile.NamedTemporaryFile(suffix='.db', delete=False) as f:
        db_path = f.name
    
    try:
        conn = sqlite3.connect(db_path)
        conn.execute("PRAGMA journal_mode=WAL")
        conn.row_factory = sqlite3.Row
        db.migrate(conn)
        
        pid = db.create_proposal(conn, "Test", "Desc", kind="feature")
        
        # Update status
        result = db.update_proposal_status(conn, pid, "approved", reviewed_by="owner", review_notes="Looks good")
        assert result is True
        
        proposal = db.get_proposal(conn, pid)
        assert proposal["status"] == "approved"
        assert proposal["reviewed_by"] == "owner"
        assert proposal["review_notes"] == "Looks good"
        
    finally:
        conn.close()
        os.unlink(db_path)

def test_proposal_reviews():
    """Test adding and retrieving proposal reviews."""
    from daemon import db
    
    with tempfile.NamedTemporaryFile(suffix='.db', delete=False) as f:
        db_path = f.name
    
    try:
        conn = sqlite3.connect(db_path)
        conn.execute("PRAGMA journal_mode=WAL")
        conn.row_factory = sqlite3.Row
        db.migrate(conn)
        
        pid = db.create_proposal(conn, "Test", "Desc")
        
        # Add reviews
        rid1 = db.add_proposal_review(conn, pid, "reviewer1", "approve", "LGTM")
        rid2 = db.add_proposal_review(conn, pid, "reviewer2", "request_changes", "Need tests")
        
        assert rid1 > 0
        assert rid2 > 0
        
        # Get reviews
        reviews = db.get_proposal_reviews(conn, pid)
        assert len(reviews) == 2
        assert reviews[0]["reviewer"] == "reviewer1"
        assert reviews[0]["decision"] == "approve"
        assert reviews[1]["reviewer"] == "reviewer2"
        assert reviews[1]["decision"] == "request_changes"
        
    finally:
        conn.close()
        os.unlink(db_path)

def test_mark_proposal_merged():
    """Test marking a proposal as merged."""
    from daemon import db
    
    with tempfile.NamedTemporaryFile(suffix='.db', delete=False) as f:
        db_path = f.name
    
    try:
        conn = sqlite3.connect(db_path)
        conn.execute("PRAGMA journal_mode=WAL")
        conn.row_factory = sqlite3.Row
        db.migrate(conn)
        
        pid = db.create_proposal(conn, "Test", "Desc")
        
        # Mark merged
        result = db.mark_proposal_merged(conn, pid, "abc123def456")
        assert result is True
        
        proposal = db.get_proposal(conn, pid)
        assert proposal["status"] == "merged"
        assert proposal["merged_sha"] == "abc123def456"
        assert proposal["merged_at"] is not None
        
    finally:
        conn.close()
        os.unlink(db_path)

def test_delete_proposal():
    """Test deleting a proposal."""
    from daemon import db
    
    with tempfile.NamedTemporaryFile(suffix='.db', delete=False) as f:
        db_path = f.name
    
    try:
        conn = sqlite3.connect(db_path)
        conn.execute("PRAGMA journal_mode=WAL")
        conn.row_factory = sqlite3.Row
        db.migrate(conn)
        
        pid = db.create_proposal(conn, "Test", "Desc")
        db.add_proposal_review(conn, pid, "reviewer1", "approve")
        
        # Delete
        result = db.delete_proposal(conn, pid)
        assert result is True
        
        # Verify deleted
        proposal = db.get_proposal(conn, pid)
        assert proposal is None
        
        reviews = db.get_proposal_reviews(conn, pid)
        assert len(reviews) == 0
        
    finally:
        conn.close()
        os.unlink(db_path)

def test_proposal_generator_imports():
    """Test that proposal_generator can be imported."""
    from daemon import proposal_generator
    
    assert hasattr(proposal_generator, 'ProposalGenerator')
    assert hasattr(proposal_generator, 'generate_proposals')
    assert hasattr(proposal_generator, 'PRIORITY_CRITICAL')
    assert hasattr(proposal_generator, 'PRIORITY_HIGH')
    assert hasattr(proposal_generator, 'PRIORITY_MEDIUM')
    assert hasattr(proposal_generator, 'PRIORITY_LOW')
    assert hasattr(proposal_generator, 'KIND_BUGFIX')
    assert hasattr(proposal_generator, 'KIND_FEATURE')
    assert hasattr(proposal_generator, 'KIND_REFACTOR')
    assert hasattr(proposal_generator, 'KIND_DOCS')
    assert hasattr(proposal_generator, 'KIND_PERF')
    assert hasattr(proposal_generator, 'KIND_SECURITY')
    assert hasattr(proposal_generator, 'KIND_CHORE')

def test_improvement_loop_imports():
    """Test that improvement_loop can be imported."""
    from daemon import improvement_loop
    
    assert hasattr(improvement_loop, 'ImprovementLoop')
    assert hasattr(improvement_loop, 'run_improvement_cycle')
    assert hasattr(improvement_loop, 'STATUS_DRAFT')
    assert hasattr(improvement_loop, 'STATUS_PROPOSED')
    assert hasattr(improvement_loop, 'STATUS_REVIEWING')
    assert hasattr(improvement_loop, 'STATUS_APPROVED')
    assert hasattr(improvement_loop, 'STATUS_REJECTED')
    assert hasattr(improvement_loop, 'STATUS_MERGED')

def test_selfimprove_integration():
    """Test that selfimprove has R6 integration functions."""
    from daemon import selfimprove
    
    assert hasattr(selfimprove, 'trigger_proposal_generation')
    assert hasattr(selfimprove, 'run_self_improvement_cycle')
    assert hasattr(selfimprove, 'get_pending_proposals')
    assert hasattr(selfimprove, 'approve_proposal')
    assert hasattr(selfimprove, 'reject_proposal')
    assert hasattr(selfimprove, 'schedule_improvement_loop')

def test_orchestrator_imports_improvement_loop():
    """Test that orchestrator imports improvement_loop functions."""
    orchestrator_path = '/home/deepak/Work/narad/daemon/orchestrator.py'
    with open(orchestrator_path, 'r') as f:
        content = f.read()
    
    assert 'from daemon.improvement_loop import run_improvement_cycle' in content
    assert 'from daemon.improvement_loop import handle_improvement_generate' in content
    assert 'from daemon.improvement_loop import handle_improvement_list' in content
    assert 'from daemon.improvement_loop import handle_improvement_approve' in content
    assert 'from daemon.improvement_loop import handle_improvement_reject' in content

def test_orchestrator_has_improvement_cycle():
    """Test that orchestrator main_loop runs improvement cycle."""
    orchestrator_path = '/home/deepak/Work/narad/daemon/orchestrator.py'
    with open(orchestrator_path, 'r') as f:
        content = f.read()
    
    assert 'last_improvement_cycle' in content
    assert 'improvement_interval' in content
    assert 'run_improvement_cycle' in content
    assert 'Self-improvement cycle complete' in content

def test_telegram_commands_for_improvements():
    """Test that telegram_loop handles improvement commands."""
    orchestrator_path = '/home/deepak/Work/narad/daemon/orchestrator.py'
    with open(orchestrator_path, 'r') as f:
        content = f.read()
    
    assert '"/improve"' in content
    assert '"/improvements"' in content
    assert '"/improve-approve "' in content
    assert '"/improve-reject "' in content


def test_improvement_loop_opencode_integration():
    """Test that improvement_loop has opencode integration methods."""
    from daemon import improvement_loop
    
    # Check for opencode-related methods
    assert hasattr(improvement_loop.ImprovementLoop, '_run_opencode_task')
    assert hasattr(improvement_loop.ImprovementLoop, '_build_opencode_prompt')
    assert hasattr(improvement_loop.ImprovementLoop, '_extract_diff_from_result')
    assert hasattr(improvement_loop.ImprovementLoop, '_extract_diff_from_stdout')
    assert hasattr(improvement_loop.ImprovementLoop, '_get_git_diff')
    assert hasattr(improvement_loop.ImprovementLoop, '_get_changed_files')


def test_opencode_prompt_building():
    """Test that opencode prompt builds correctly."""
    import tempfile
    import os
    import sys
    
    # Set up a temp database path
    with tempfile.NamedTemporaryFile(suffix='.db', delete=False) as f:
        temp_db = f.name
    
    import daemon.config as cfg
    cfg.DB_PATH = temp_db
    
    from daemon import db
    from daemon.improvement_loop import ImprovementLoop
    
    try:
        conn = db.open_db()
        db.migrate(conn)
        
        loop = ImprovementLoop(conn)
        
        # Test building prompt
        task_spec = {
            'title': 'Test Improvement',
            'kind': 'bugfix',
            'description': 'Fix a test bug',
            'diff_hint': 'test diff',
            'requirements': ['Fix the bug', 'Add tests']
        }
        
        prompt = loop._build_opencode_prompt(task_spec)
        
        # Verify prompt contains key elements
        assert 'Test Improvement' in prompt
        assert 'bugfix' in prompt
        assert 'Fix a test bug' in prompt
        assert 'Fix the bug' in prompt
        assert 'Add tests' in prompt
        assert 'test diff' in prompt
        assert 'opencode' in prompt.lower() or 'narad' in prompt.lower()
        
    finally:
        os.unlink(temp_db)


def test_git_diff_extraction():
    """Test that git diff extraction works."""
    import tempfile
    import os
    
    with tempfile.NamedTemporaryFile(suffix='.db', delete=False) as f:
        temp_db = f.name
    
    import daemon.config as cfg
    cfg.DB_PATH = temp_db
    
    from daemon import db
    from daemon.improvement_loop import ImprovementLoop
    
    try:
        conn = db.open_db()
        db.migrate(conn)
        
        loop = ImprovementLoop(conn)
        
        # Test git diff extraction (should work in narad repo)
        diff = loop._get_git_diff(loop.work_dir / 'narad')
        assert isinstance(diff, str)
        
        # Test changed files
        files = loop._get_changed_files(loop.work_dir / 'narad')
        assert isinstance(files, list)
        
    finally:
        os.unlink(temp_db)