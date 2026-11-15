"""R2 Researcher Context tests: web search, fetch, query logging, untrusted output,
hybrid knowledge+research query."""
import json
import tempfile
import time
from pathlib import Path
from unittest.mock import patch, MagicMock

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import daemon.config as cfg
import daemon.researcher as rs
import daemon.db as db
import daemon.knowledge as kn


def test_search_web_mock():
    """search_web returns structured results."""
    with tempfile.TemporaryDirectory() as d:
        cfg.MEMORY_DIR = Path(d)
        
        # Mock the fetch to return fake DDG HTML
        fake_html = """
        <html>
        <a class="result__title" href="https://example.com/page1">Test Title 1</a>
        <a class="result__url" href="https://example.com/page1">example.com/page1</a>
        <a class="result__snippet" href="#">This is a test snippet about deployment.</a>
        <a class="result__title" href="https://example.com/page2">Test Title 2</a>
        <a class="result__url" href="https://example.com/page2">example.com/page2</a>
        <a class="result__snippet" href="#">Another snippet about CI/CD pipelines.</a>
        </html>
        """
        
        with patch('daemon.researcher._fetch_url', return_value=fake_html):
            results = rs.search_web("deployment CI/CD", max_results=2)
            
            assert len(results) == 2
            assert results[0]["title"] == "Test Title 1"
            assert "deployment" in results[0]["snippet"].lower()
            assert results[1]["title"] == "Test Title 2"
            assert "ci/cd" in results[1]["snippet"].lower()


def test_search_web_blocked_domain():
    """search_web blocks non-allowlisted domains."""
    with patch('daemon.researcher._fetch_url', return_value="[BLOCKED] Domain not in allowlist: evil.com"):
        results = rs.search_web("test", max_results=1)
        assert len(results) == 1
        assert "BLOCKED" in results[0]["snippet"]


def test_fetch_page_mock():
    """fetch_page extracts content from HTML."""
    fake_html = """
    <html>
    <head><title>Test Page</title></head>
    <body>
    <script>alert('xss')</script>
    <style>body{color:red}</style>
    <h1>Main Content</h1>
    <p>This is the main content of the page.</p>
    </body>
    </html>
    """
    
    with patch('daemon.researcher._fetch_url', return_value=fake_html):
        result = rs.fetch_page("https://example.com/test")
        
        assert "error" not in result
        assert result["url"] == "https://example.com/test"
        assert "Main Content" in result["content"]
        assert "This is the main content" in result["content"]
        # Scripts/styles should be stripped
        assert "alert" not in result["content"]
        assert "color:red" not in result["content"]


def test_log_query():
    """log_query writes to events table."""
    with tempfile.TemporaryDirectory() as d:
        import daemon.config as cfg_mod
        cfg_mod.MEMORY_DIR = Path(d)
        cfg_mod.DB_PATH = str(Path(d) / "test.db")
        
        conn = db.open_db()
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS events(ts REAL, kind TEXT, text TEXT);
        """)
        
        rs.log_query("test query", "web")
        
        row = conn.execute("SELECT kind, text FROM events WHERE kind='research_query'").fetchone()
        assert row is not None
        assert row["kind"] == "research_query"
        data = json.loads(row["text"])
        assert data["query"] == "test query"
        assert data["source"] == "web"


def test_researcher_query_structure():
    """researcher_query returns untrusted structure with search results."""
    with tempfile.TemporaryDirectory() as d:
        cfg.MEMORY_DIR = Path(d)
        
        fake_html = """
        <html>
        <a class="result__title" href="https://example.com/page1">Test Title</a>
        <a class="result__url" href="https://example.com/page1">example.com/page1</a>
        <a class="result__snippet" href="#">Test snippet about deployment.</a>
        </html>
        """
        
        with patch('daemon.researcher._fetch_url', return_value=fake_html):
            result = rs.researcher_query("deployment strategies")
            
            assert "question" in result
            assert result["question"] == "deployment strategies"
            assert "search_results" in result
            assert "detailed_pages" in result
            assert "system_prompt" in result
            assert result["trusted"] is False
            assert result["source"] == "researcher"
            assert "UNTRUSTED" in result["system_prompt"] or "untrusted" in result["system_prompt"].lower()


def test_researcher_no_private_data_access():
    """Researcher system prompt explicitly forbids private data access."""
    prompt = rs.RESEARCHER_SYSTEM_PROMPT.lower()
    
    assert "no access to private data" in prompt
    assert "no tokens" in prompt
    assert "no run history" in prompt
    assert "notion data" in prompt or "internal state" in prompt
    assert "untrusted" in prompt


def test_hybrid_query_structure():
    """hybrid_query combines knowledge + researcher."""
    with tempfile.TemporaryDirectory() as d:
        cfg.MEMORY_DIR = Path(d)
        
        # Setup knowledge index
        conn = kn.init_index()
        conn.execute("INSERT INTO docs(source, path, title, content, tags, ts) VALUES(?,?,?,?,?,?)",
                     ("wiki", "deploy.md", "Deploy", "Deploy strategy content", "wiki", time.time()))
        conn.commit()
        
        fake_html = """
        <html>
        <a class="result__title" href="https://example.com/page1">Web Deploy</a>
        <a class="result__url" href="https://example.com/page1">example.com/page1</a>
        <a class="result__snippet" href="#">Web deploy snippet.</a>
        </html>
        """
        
        with patch('daemon.researcher._fetch_url', return_value=fake_html):
            result = rs.hybrid_query("deployment")
            
            assert "question" in result
            assert "knowledge" in result
            assert "research" in result
            assert "combined_context" in result
            
            # Knowledge should be trusted
            assert result["knowledge"]["trusted"] is True
            assert result["knowledge"]["source"] == "knowledge_index"
            
            # Research should be untrusted
            assert result["research"]["trusted"] is False
            assert result["research"]["source"] == "web_researcher"
            
            # Combined context should label them
            ctx = result["combined_context"]
            assert "TRUSTED KNOWLEDGE" in ctx or "trusted" in ctx.lower()
            assert "UNTRUSTED WEB" in ctx or "untrusted" in ctx.lower()


def test_combined_context_formatting():
    """_format_combined labels sources correctly."""
    knowledge = [{"source": "wiki", "path": "a.md", "snippet": "knowledge content"}]
    web = {"search_results": [{"url": "https://ex.com", "title": "Web", "snippet": "web content"}]}
    
    ctx = rs._format_combined(knowledge, web)
    
    assert "TRUSTED KNOWLEDGE" in ctx
    assert "UNTRUSTED WEB" in ctx
    assert "wiki:a.md" in ctx
    assert "web content" in ctx


if __name__ == "__main__":
    for fn in [test_search_web_mock, test_search_web_blocked_domain,
               test_fetch_page_mock, test_log_query,
               test_researcher_query_structure, test_researcher_no_private_data_access,
               test_hybrid_query_structure, test_combined_context_formatting]:
        fn()
        print(f"{fn.__name__}: pass")
    print("R2 Researcher Context: all pass")