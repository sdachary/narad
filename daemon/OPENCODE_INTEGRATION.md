# Opencode Integration for Self-Improvement Loop

## Overview

The R6 Self-Improvement Loop uses **opencode** (OpenCode CLI) to automatically implement approved improvement proposals. This document describes the integration architecture.

## Execution Flow

```
1. Proposal approved via Telegram (/improve-approve <id>)
2. ImprovementLoop._execute_approved() called
3. _run_opencode_task() builds prompt and runs opencode
4. Opencode executes in Narad repo workspace
5. Changes extracted via git diff
6. Proposal status updated to "reviewing" with diff
7. Verification runs (lint/typecheck/tests)
8. If verified, merged via git push
```

## Opencode Command

```bash
opencode run \
  --standalone \
  --format json \
  --auto \
  --prompt "<detailed prompt>" \
  /path/to/narad/repo
```

### Flags Explained

| Flag | Purpose |
|------|---------|
| `--standalone` | Runs with private server (no background service needed) |
| `--format json` | Outputs structured JSON for parsing |
| `--auto` | Auto-approves permissions (for automation) |
| `--prompt` | The detailed task prompt |

## Prompt Template

The prompt includes:
- **Title & Kind** - Bugfix, feature, refactor, etc.
- **Description** - Full proposal description
- **Requirements** - Checklist of implementation requirements
- **Context** - Auto-generated, minimal/focused changes
- **Diff Hint** - Related changes from proposal generation

## Output Processing

1. **JSON Parsing** - Attempt to parse opencode's JSON output
2. **Diff Extraction** - Extract diff from result or fallback to `git diff`
3. **File List** - Get changed files via `git diff --name-only`

## Error Handling

- **Timeout**: 5 minutes (configurable)
- **Non-zero exit**: Returns error with stderr
- **JSON parse failure**: Falls back to stdout parsing
- **No changes**: Returns empty diff

## Security

- Runs with `--auto` flag (auto-approves permissions)
- Runs in isolated workspace (Narad repo only)
- No network access beyond what opencode needs
- Changes require verification before merge

## Configuration

| Setting | Default | Description |
|---------|---------|-------------|
| `work_dir` | `$NARAD_WORK_DIR/narad` | Repository to modify |
| `timeout` | 300s | Execution timeout |
| `opencode_bin` | `opencode` | CLI binary path |

## Testing

Run a manual test:

```bash
# In Narad repo
opencode run --standalone --format json --auto --prompt "Add a comment to test file" .
```

## Integration Points

### ImprovementLoop Methods

- `_run_opencode_task()` - Main execution entry point
- `_build_opencode_prompt()` - Builds detailed prompt
- `_extract_diff_from_result()` - Parses JSON output
- `_extract_diff_from_stdout()` - Fallback parsing
- `_get_git_diff()` - Git diff fallback
- `_get_changed_files()` - Lists modified files

### Telegram Commands

- `/improve-approve <id>` - Approves and triggers execution
- `/improve-reject <id>` - Rejects proposal

## Monitoring

- Execution logged to Telegram
- Diff stored in database for review
- Raw output kept for debugging (last 5000 chars)

## Future Improvements

1. **Worktree support** - Use `--worktree` for isolated branches
2. **Session continuation** - Use `--continue` for multi-step tasks
3. **Model selection** - Allow `--model` flag for specific providers
4. **Parallel execution** - Run multiple proposals concurrently
5. **Better diff parsing** - Parse opencode's structured output