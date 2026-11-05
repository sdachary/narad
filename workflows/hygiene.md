# HYGIENE WORKFLOW (status: Hygiene)

## Purpose
Audit and clean stale/clutter folders and files in the `/Work` directory (or configurable path). Follows guardrails pattern: pattern-based rules, summary table, ask-before-remove.

## Behavior contract (adapted from CLAUDE.md)

- **Think before acting:** state assumptions; if a candidate is ambiguous, mark it `unsure` and leave it — never guess what the owner wants gone.
- **Simplicity:** only the candidate classes below; no new heuristics, no "while I'm here" additions.
- **Surgical:** scan phase touches nothing; clean phase removes ONLY the items the owner explicitly ticked; unrelated clutter is reported, not touched.
- **Verified:** before any removal, confirm a backup/restore path exists for anything outside git; after, re-report sizes and counts vs the scan table; if verification fails, abort the rest and say so.

## Guardrails (pattern-based, read-only until explicit confirm)

### 1. Stale directories
- **Rule**: Directory in `/Work` with no file modification in last 60 days AND not in `status_priority` active list → marked `stale-candidate`
- **Exempt**: Directories containing `.git`, currently running projects (narad, sampada, active repos per daemon poll)

### 2. Python cache clutter
- **Rule**: `__pycache__` directories under any `src/` or project root → marked `cache-candidate`
- **Exception**: Keep if project is currently active (daemon poll shows recent runs)

### 3. Old model/cache artifacts
- **Rule**: Files matching `*.pyc`, `.pytest_cache/`, `.mypy_cache/` → marked `artifact-candidate`
- **Exception**: Keep if project has recent runs in narad DB

### 4. Large obsolete media
- **Rule**: Image/asset files > 5MB in non-active project directories → marked `large-candidate`
- **Exception**: Keep if referenced in documentation or portfolio

## Summary Table Format
```
+-------------------+------------+----------+--------------+-----------+
| Directory         | Age (days) | Type     | Action       | Select      |
+-------------------+------------+----------+--------------+-----------+
| fno/__pycache__   | 0          | cache    [ ]   | remove       [ ] |
| open-design/assets| 52         | large    [ ]   | remove       [ ] |
| acharylab-dotfiles| 51         | stale    [ ]   | remove       [ ] |
+-------------------+------------+----------+--------------+-----------+
```

## Workflow Steps
1. **Scan** → run `narad hygiene scan` → produce summary table
2. **Review** → user examines table, selects items to remove (check boxes)
3. **Confirm** → user triggers `narad hygiene clean` → remove selected items
4. **Report** → post-clean summary of what was removed, new total freed space

## Cost
- Zero model calls: pure filesystem scan, no external API
- Follows cost_gate: no new dependencies, stdlib only