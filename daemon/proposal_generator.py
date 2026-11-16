"""R6 Self-Improvement Loop: Proposal Generator

Generates improvement proposals by analyzing:
- Failed runs and error patterns
- Code quality metrics (lint, typecheck, test failures)
- Performance regressions
- Security findings
- Lessons learned from past runs
- User feedback from needs-you panel
"""

import json
import subprocess
import time
from pathlib import Path
from typing import Any

import daemon.config as cfg
from daemon import db


# Proposal kinds
KIND_BUGFIX = "bugfix"
KIND_FEATURE = "feature"
KIND_REFACTOR = "refactor"
KIND_DOCS = "docs"
KIND_PERF = "perf"
KIND_SECURITY = "security"
KIND_CHORE = "chore"

# Priority levels
PRIORITY_CRITICAL = 1
PRIORITY_HIGH = 2
PRIORITY_MEDIUM = 3
PRIORITY_LOW = 4


class ProposalGenerator:
    """Generates improvement proposals from various sources."""
    
    def __init__(self, conn=None):
        self.conn = conn or db.open_db()
        self.work_dir = Path(cfg.WORK_DIR)
    
    def generate_all(self) -> list[dict]:
        """Generate all possible proposals from all sources."""
        proposals = []
        
        # Source 1: Failed runs analysis
        proposals.extend(self._from_failed_runs())
        
        # Source 2: Code quality (lint/typecheck failures in recent pushes)
        proposals.extend(self._from_code_quality())
        
        # Source 3: Performance regressions
        proposals.extend(self._from_performance())
        
        # Source 4: Security findings
        proposals.extend(self._from_security())
        
        # Source 5: Lessons learned
        proposals.extend(self._from_lessons())
        
        # Source 6: Needs-you panel feedback
        proposals.extend(self._from_needs_you())
        
        # Deduplicate by title similarity
        return self._deduplicate(proposals)
    
    def _from_failed_runs(self) -> list[dict]:
        """Analyze recent failed runs for patterns."""
        proposals = []
        
        # Get recent error runs
        rows = self.conn.execute("""
            SELECT title, outcome, notes, repo, started
            FROM runs
            WHERE outcome LIKE 'error:%' OR outcome LIKE 'blocked:%'
            ORDER BY started DESC LIMIT 20
        """).fetchall()
        
        # Group by error type
        error_groups = {}
        for row in rows:
            error_type = row["outcome"].split(":")[0] if ":" in row["outcome"] else row["outcome"]
            key = f"{error_type}:{row['title'][:50]}"
            if key not in error_groups:
                error_groups[key] = {"count": 0, "examples": [], "repos": set()}
            error_groups[key]["count"] += 1
            error_groups[key]["examples"].append(row["notes"][:200])
            if row["repo"]:
                error_groups[key]["repos"].add(row["repo"])
        
        # Create proposals for repeated errors
        for key, data in error_groups.items():
            if data["count"] >= 2:  # At least 2 occurrences
                proposals.append({
                    "title": f"Fix recurring {key.split(':')[0]}: {key.split(':')[1]}",
                    "description": (
                        f"Observed {data['count']} occurrences of this error pattern.\n\n"
                        f"Example errors:\n" + "\n".join(f"- {ex}" for ex in data["examples"][:3]) + "\n\n"
                        f"Affected repos: {', '.join(data['repos']) if data['repos'] else 'unknown'}"
                    ),
                    "kind": KIND_BUGFIX,
                    "priority": PRIORITY_HIGH if data["count"] >= 5 else PRIORITY_MEDIUM,
                })
        
        return proposals
    
    def _from_code_quality(self) -> list[dict]:
        """Analyze code quality issues from recent verify outputs."""
        proposals = []
        
        # Get runs with non-green verify status
        rows = self.conn.execute("""
            SELECT title, verify_status, diff_stats, repo, push_sha, started
            FROM runs
            WHERE verify_status != 'green' AND verify_status != ''
            ORDER BY started DESC LIMIT 20
        """).fetchall()
        
        for row in rows:
            if not row["verify_status"] or row["verify_status"] == "green":
                continue
            
            # Parse verify output for specific issues
            issues = self._parse_verify_issues(row["verify_status"])
            if issues:
                proposals.append({
                    "title": f"Fix {row['verify_status'].lower()} in {row['title'][:50]}",
                    "description": (
                        f"Verification failed with status: {row['verify_status']}\n\n"
                        f"Detected issues:\n" + "\n".join(f"- {issue}" for issue in issues) + "\n\n"
                        f"Repo: {row['repo'] or 'unknown'}"
                    ),
                    "diff": row["diff_stats"][:1000] if row["diff_stats"] else "",
                    "kind": KIND_BUGFIX if "error" in row["verify_status"].lower() else KIND_REFACTOR,
                    "priority": PRIORITY_HIGH if "error" in row["verify_status"].lower() else PRIORITY_MEDIUM,
                })
        
        return proposals
    
    def _parse_verify_issues(self, verify_output: str) -> list[str]:
        """Parse verify output for specific actionable issues."""
        issues = []
        lines = verify_output.split("\n")
        
        for line in lines:
            line_lower = line.lower()
            if any(keyword in line_lower for keyword in [
                "error", "failed", "unresolved", "undefined", "unused",
                "deprecated", "warning", "todo", "fixme", "hack"
            ]):
                # Clean up the line
                cleaned = line.strip()
                if cleaned and len(cleaned) > 10:
                    issues.append(cleaned[:200])
        
        return issues[:10]  # Limit to top 10
    
    def _from_performance(self) -> list[dict]:
        """Analyze performance metrics for regressions."""
        proposals = []
        
        # Check if we have timing data in runs
        rows = self.conn.execute("""
            SELECT title, started, finished, outcome, notes
            FROM runs
            WHERE finished IS NOT NULL AND started IS NOT NULL
            ORDER BY started DESC LIMIT 50
        """).fetchall()
        
        durations = []
        for row in rows:
            if row["finished"] and row["started"]:
                duration = row["finished"] - row["started"]
                durations.append((row["title"], duration, row["outcome"]))
        
        if len(durations) >= 10:
            # Find slowest tasks
            durations.sort(key=lambda x: x[1], reverse=True)
            slow_threshold = durations[0][1] * 0.8  # 80% of slowest
            
            for title, duration, outcome in durations[:5]:
                if duration > slow_threshold and outcome == "ok":
                    proposals.append({
                        "title": f"Optimize slow task: {title[:60]}",
                        "description": (
                            f"Task takes {duration:.1f}s (top 20% slowest).\n"
                            f"Consider caching, parallelization, or algorithmic improvements."
                        ),
                        "kind": KIND_PERF,
                        "priority": PRIORITY_LOW,
                    })
        
        return proposals
    
    def _from_security(self) -> list[dict]:
        """Generate proposals from security findings."""
        proposals = []
        
        # Run a quick security scan on tracked repos
        repos = self.conn.execute("""
            SELECT DISTINCT repo FROM runs WHERE repo IS NOT NULL AND repo != ''
        """).fetchall()
        
        for row in repos[:5]:  # Limit to 5 repos
            repo_path = row["repo"].split(",")[0] if row["repo"] else None
            if not repo_path:
                continue
            
            path = Path(repo_path)
            if not path.exists():
                continue
            
            # Check for common security issues
            findings = self._scan_repo_security(path)
            for finding in findings:
                proposals.append({
                    "title": f"Security: {finding['title']}",
                    "description": finding["description"],
                    "kind": KIND_SECURITY,
                    "priority": finding["priority"],
                })
        
        return proposals
    
    def _scan_repo_security(self, repo_path: Path) -> list[dict]:
        """Quick security scan of a repository."""
        findings = []
        
        # Check for hardcoded secrets patterns
        secret_patterns = [
            (r"api[_-]?key\s*[=:]\s*['\"][^'\"]{20,}", "Potential API key"),
            (r"secret\s*[=:]\s*['\"][^'\"]{20,}", "Potential secret"),
            (r"password\s*[=:]\s*['\"][^'\"]{8,}", "Potential password"),
            (r"token\s*[=:]\s*['\"][^'\"]{20,}", "Potential token"),
        ]
        
        try:
            for pattern, desc in secret_patterns:
                result = subprocess.run(
                    ["grep", "-r", "-i", "-E", pattern, ".", "--include=*.py", "--include=*.js", "--include=*.ts", "--include=*.json"],
                    cwd=repo_path, capture_output=True, text=True, timeout=30
                )
                if result.stdout.strip():
                    findings.append({
                        "title": f"{desc} in {repo_path.name}",
                        "description": f"Found potential {desc.lower()} in repository. Please review and use environment variables or secret management.",
                        "priority": PRIORITY_HIGH,
                    })
        except Exception:
            pass  # Scan failures are non-blocking
        
        # Check for outdated dependencies with known vulnerabilities
        try:
            # Python: check for safety
            if (repo_path / "requirements.txt").exists() or (repo_path / "pyproject.toml").exists():
                result = subprocess.run(
                    ["pip-audit", "--dry-run", "--format=json"],
                    cwd=repo_path, capture_output=True, text=True, timeout=60
                )
                if result.returncode != 0 and result.stdout:
                    try:
                        vulns = json.loads(result.stdout)
                        for vuln in vulns.get("vulnerabilities", [])[:3]:
                            findings.append({
                                "title": f"Vulnerable dependency: {vuln.get('name', 'unknown')}",
                                "description": f"Version {vuln.get('installed_version')} has known vulnerability: {vuln.get('description', 'See advisory')}",
                                "priority": PRIORITY_HIGH,
                            })
                    except json.JSONDecodeError:
                        pass
        except Exception:
            pass
        
        return findings
    
    def _from_lessons(self) -> list[dict]:
        """Generate proposals from lessons learned."""
        proposals = []
        
        lessons = db.read_lessons()
        if not lessons:
            return proposals
        
        # Group lessons by theme
        themes = {}
        for lesson in lessons[-50:]:  # Last 50 lessons
            lesson_text = lesson.get("lesson", "").lower()
            
            # Categorize
            if any(kw in lesson_text for kw in ["error", "fail", "blocked", "retry"]):
                theme = "reliability"
            elif any(kw in lesson_text for kw in ["slow", "timeout", "performance"]):
                theme = "performance"
            elif any(kw in lesson_text for kw in ["test", "coverage", "lint", "type"]):
                theme = "quality"
            elif any(kw in lesson_text for kw in ["security", "vuln", "secret", "auth"]):
                theme = "security"
            else:
                theme = "general"
            
            if theme not in themes:
                themes[theme] = []
            themes[theme].append(lesson)
        
        # Create proposals for themes with multiple lessons
        for theme, lessons_list in themes.items():
            if len(lessons_list) >= 3:
                sample = [l.get("lesson", "")[:150] for l in lessons_list[:3]]
                proposals.append({
                    "title": f"Improve {theme}: {len(lessons_list)} related lessons",
                    "description": (
                        f"Found {len(lessons_list)} lessons related to {theme}.\n\n"
                        f"Examples:\n" + "\n".join(f"- {s}" for s in sample) + "\n\n"
                        f"Consider systematic improvement in this area."
                    ),
                    "kind": KIND_REFACTOR if theme == "quality" else KIND_BUGFIX,
                    "priority": PRIORITY_MEDIUM,
                })
        
        return proposals
    
    def _from_needs_you(self) -> list[dict]:
        """Generate proposals from needs-you panel feedback."""
        proposals = []
        
        try:
            from daemon import needsyou as ny
            waiting = ny.get_waiting()
            
            # Group by common themes
            themes = {}
            for item in waiting:
                title = item.get("title", "").lower()
                if any(kw in title for kw in ["test", "coverage"]):
                    theme = "testing"
                elif any(kw in title for kw in ["doc", "readme", "comment"]):
                    theme = "documentation"
                elif any(kw in title for kw in ["refactor", "cleanup", "tech debt"]):
                    theme = "refactoring"
                elif any(kw in title for kw in ["perf", "slow", "optimize"]):
                    theme = "performance"
                else:
                    theme = "general"
                
                if theme not in themes:
                    themes[theme] = []
                themes[theme].append(item)
            
            for theme, items in themes.items():
                if len(items) >= 2:
                    sample = [i.get("title", "")[:80] for i in items[:3]]
                    proposals.append({
                        "title": f"Address {theme} needs: {len(items)} items in panel",
                        "description": (
                            f"Needs-you panel has {len(items)} items related to {theme}.\n\n"
                            f"Items:\n" + "\n".join(f"- {s}" for s in sample) + "\n\n"
                            f"Consider creating a focused improvement task."
                        ),
                        "kind": KIND_REFACTOR if theme == "refactoring" else KIND_FEATURE,
                        "priority": PRIORITY_MEDIUM,
                    })
        except Exception:
            pass
        
        return proposals
    
    def _deduplicate(self, proposals: list[dict]) -> list[dict]:
        """Remove duplicate proposals by title similarity."""
        seen = set()
        unique = []
        
        for prop in proposals:
            # Create a normalized key
            key = prop["title"].lower().strip()
            key = "".join(c for c in key if c.isalnum() or c.isspace())
            key = " ".join(key.split()[:8])  # First 8 words
            
            if key not in seen:
                seen.add(key)
                unique.append(prop)
        
        return unique
    
    def save_proposals(self, proposals: list[dict]) -> list[int]:
        """Save proposals to database, return list of created IDs."""
        created_ids = []
        for prop in proposals:
            proposal_id = db.create_proposal(
                self.conn,
                title=prop["title"],
                description=prop["description"],
                diff=prop.get("diff", ""),
                kind=prop.get("kind", KIND_FEATURE),
                priority=prop.get("priority", PRIORITY_MEDIUM),
                notion_id=prop.get("notion_id"),
            )
            created_ids.append(proposal_id)
        return created_ids
    
    def run_generation_cycle(self) -> dict:
        """Run a full generation cycle and return stats."""
        start = time.time()
        proposals = self.generate_all()
        saved = self.save_proposals(proposals)
        elapsed = time.time() - start
        
        return {
            "generated": len(proposals),
            "saved": len(saved),
            "ids": saved,
            "elapsed_seconds": round(elapsed, 2),
        }


def generate_proposals(conn=None) -> dict:
    """Convenience function to run a generation cycle."""
    generator = ProposalGenerator(conn)
    return generator.run_generation_cycle()