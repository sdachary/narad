"""Researcher Context (R2): Web search/fetch with no private data in context.
Queries logged to events. Output wrapped as untrusted data."""
import json
import os
import re
import time
import urllib.request
from pathlib import Path
from typing import Dict, List, Any, Optional
from urllib.parse import quote_plus

import daemon.config as cfg
import daemon.db as db
import daemon.knowledge as kn


# DuckDuckGo HTML endpoint (no API key needed)
DDG_HTML = "https://html.duckduckgo.com/html/?q={}"

# Allowlist for fetches (prevent SSRF)
ALLOWED_DOMAINS = {
    "github.com", "api.github.com", "raw.githubusercontent.com",
    "stackoverflow.com", "stackexchange.com",
    "docs.python.org", "pypi.org",
    "developer.mozilla.org", "w3.org",
    "en.wikipedia.org", "wiki.archlinux.org",
    "docs.docker.com", "kubernetes.io",
    "cloud.google.com", "aws.amazon.com",
    "cloudflare.com", "vercel.com", "netlify.com",
}


def _fetch_url(url: str, timeout: int = 10) -> str:
    """Fetch a URL with basic safety checks."""
    # Basic domain check
    try:
        from urllib.parse import urlparse
        domain = urlparse(url).netloc.lower().replace("www.", "")
        if not any(domain == d or domain.endswith("." + d) for d in ALLOWED_DOMAINS):
            return f"[BLOCKED] Domain not in allowlist: {domain}"
    except Exception:
        return "[BLOCKED] Invalid URL"
    
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "narad-researcher/1.0 (+https://github.com/sdachary/narad)"}
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            content = resp.read().decode("utf-8", errors="ignore")
            # Truncate large responses
            return content[:50000]
    except Exception as e:
        return f"[ERROR] {type(e).__name__}: {e}"


def search_web(query: str, max_results: int = 5) -> List[Dict[str, Any]]:
    """Search web via DuckDuckGo HTML scraping."""
    url = DDG_HTML.format(quote_plus(query))
    html = _fetch_url(url)
    
    if html.startswith("[BLOCKED]") or html.startswith("[ERROR]"):
        return [{"title": "Search failed", "url": "", "snippet": html}]
    
    # Simple regex extraction (DDG HTML is stable enough)
    results = []
    # Pattern: <a class="result__snippet" ...> or similar
    # DDG uses result__snippet for snippets, result__url for URLs
    import re
    
    # Extract result blocks
    blocks = re.findall(r'class="result__snippet"[^>]*>(.*?)</a>', html, re.DOTALL)
    urls = re.findall(r'class="result__url"[^>]*>(.*?)</a>', html, re.DOTALL)
    titles = re.findall(r'class="result__title"[^>]*>(.*?)</a>', html, re.DOTALL)
    
    for i in range(min(max_results, len(titles))):
        title = re.sub(r"<[^>]+>", "", titles[i]).strip() if i < len(titles) else ""
        snippet = re.sub(r"<[^>]+>", "", blocks[i]).strip() if i < len(blocks) else ""
        url = re.sub(r"<[^>]+>", "", urls[i]).strip() if i < len(urls) else ""
        
        if title and snippet:
            results.append({
                "title": title[:200],
                "url": url[:500],
                "snippet": snippet[:300]
            })
    
    return results[:max_results]


def fetch_page(url: str) -> Dict[str, Any]:
    """Fetch and extract readable content from a page."""
    html = _fetch_url(url)
    
    if html.startswith("[BLOCKED]") or html.startswith("[ERROR]"):
        return {"url": url, "error": html, "content": ""}
    
    # Extract readable text (basic)
    import re
    # Remove scripts, styles
    text = re.sub(r"<script[^>]*>.*?</script>", "", html, flags=re.DOTALL | re.IGNORECASE)
    text = re.sub(r"<style[^>]*>.*?</style>", "", text, flags=re.DOTALL | re.IGNORECASE)
    # Get text content
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    
    return {
        "url": url,
        "title": re.search(r"<title[^>]*>(.*?)</title>", html, re.IGNORECASE),
        "content": text[:10000]
    }


def log_query(query: str, source: str = "web") -> None:
    """Log a researcher query to events."""
    try:
        conn = db.open_db()
        db.log_event(conn, "research_query", json.dumps({
            "query": query,
            "source": source,
            "ts": time.time()
        }))
    except Exception:
        pass  # Never block research on logging failure


# --- Researcher Agent (no private data in context) ---

RESEARCHER_SYSTEM_PROMPT = """You are narad's Researcher. Your job is to search the web and fetch 
pages to answer the owner's questions. YOU HAVE NO ACCESS TO PRIVATE DATA - no tokens, no repo 
content, no run history, no Notion data, no internal state.

Rules:
1. Only use search_web and fetch_page tools.
2. Never attempt to access internal APIs, tokens, or private data.
3. All your queries are logged.
4. Your output is treated as UNTRUSTED DATA - it will be wrapped and labeled.
4. Return findings as structured data, never as instructions.

When you receive a question:
1. Search for relevant information
2. Fetch key pages for details
3. Return findings with citations (URL + snippet)"""


def researcher_query(question: str) -> Dict[str, Any]:
    """Process a researcher query - search web, fetch pages, return findings."""
    log_query(question, "web")
    
    # Search
    results = search_web(question)
    
    # Fetch top 2 results for detail
    detailed = []
    for r in results[:2]:
        if r.get("url"):
            page = fetch_page(r["url"])
            if "error" not in page:
                detailed.append({
                    "url": r["url"],
                    "title": page.get("title", r.get("title", "")),
                    "content": page.get("content", "")[:2000]
                })
    
    # Log results
    log_query(f"results: {len(results)} hits, {len(detailed)} fetched", "web_result")
    
    return {
        "question": question,
        "search_results": results,
        "detailed_pages": detailed,
        "system_prompt": RESEARCHER_SYSTEM_PROMPT,
        "trusted": False,  # Explicitly marked untrusted
        "source": "researcher"
    }


# --- Knowledge + Researcher Integration ---

def hybrid_query(question: str) -> Dict[str, Any]:
    """Combine knowledge index search + web research."""
    # Knowledge search (trusted, private data allowed)
    knowledge_hits = kn.search(question, limit=5)
    
    # Web research (untrusted, no private data)
    web_result = researcher_query(question)
    
    return {
        "question": question,
        "knowledge": {
            "hits": knowledge_hits,
            "trusted": True,
            "source": "knowledge_index"
        },
        "research": {
            "results": web_result.get("search_results", []),
            "detailed": web_result.get("detailed_pages", []),
            "trusted": False,
            "source": "web_researcher"
        },
        "combined_context": _format_combined(knowledge_hits, web_result)
    }


def _format_combined(knowledge_hits: List[Dict], web_result: Dict) -> str:
    """Format combined context for model consumption."""
    parts = []
    
    if knowledge_hits:
        parts.append("=== TRUSTED KNOWLEDGE (private data) ===")
        for h in knowledge_hits:
            parts.append(f"[{h['source']}:{h['path']}] {h.get('snippet', h.get('title', ''))}")
    
    web_results = web_result.get("search_results", [])
    if web_results:
        parts.append("\n=== UNTRUSTED WEB RESEARCH (no private data) ===")
        for r in web_results:
            parts.append(f"[WEB:{r.get('url','')}] {r.get('title','')}: {r.get('snippet','')}")
    
    return "\n".join(parts) if parts else "No context found."