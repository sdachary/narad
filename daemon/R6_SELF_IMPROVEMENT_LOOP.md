# R6 Self-Improvement Loop

The R6 Self-Improvement Loop enables Narad to continuously improve itself by generating, reviewing, executing, and merging improvement proposals.

## Architecture

```
┌─────────────────┐     ┌──────────────────┐     ┌─────────────────┐
│  Proposal       │────▶│  Notion Review   │────▶│  Execution      │
│  Generator      │     │  (Backlog→To Do) │     │  (opencode)     │
└─────────────────┘     └──────────────────┘     └────────┬────────┘
                                                          │
                              ┌───────────────────────────┘
                              ▼
                      ┌─────────────────┐     ┌─────────────────┐
                      │  Verification   │────▶│  Merge          │
                      │  (lint/test)    │     │  (git push)     │
                      └─────────────────┘     └─────────────────┘
```

## Components

### 1. Proposal Generator (`daemon/proposal_generator.py`)

Generates improvement proposals from multiple sources:

| Source | Description | Kinds |
|--------|-------------|-------|
| Failed runs | Analyzes recurring error patterns | bugfix |
| Code quality | Parse verify outputs (lint/typecheck failures) | bugfix, refactor |
| Performance | Detect slow tasks from run durations | perf |
| Security | Scan for secrets, vulnerable dependencies | security |
| Lessons learned | Group related lessons by theme | refactor, bugfix |
| Needs-you panel | Identify common feedback themes | feature, refactor |

**Key features:**
- Deduplication by title similarity
- Priority classification (Critical/High/Medium/Low)
- Kind classification (bugfix, feature, refactor, docs, perf, security, chore)
- Configurable generation cycle

### 2. Improvement Loop (`daemon/improvement_loop.py`)

Orchestrates the full lifecycle:

**Phase 1: Generate** → Runs proposal generator, saves to DB
**Phase 2: Propose** → Creates Notion cards in Backlog status
**Phase 3: Execute** → Runs approved proposals via opencode
**Phase 4: Merge** → Verifies and merges completed changes

**Telegram Commands:**
| Command | Description |
|---------|-------------|
| `/improve` | Manually trigger proposal generation |
| `/improvements` | List all proposals with status |
| `/improve-approve <id>` | Approve a proposal for execution |
| `/improve-reject <id>` | Reject a proposal |

### 3. Database Schema (`daemon/db.py`)

**Tables:**
- `improvement_proposals` - Proposal metadata, status, diff, priority
- `proposal_reviews` - Review history with decisions and notes

**Status Flow:**
```
draft → proposed → reviewing → approved → merged
              ↘️ rejected (at any stage)
```

### 4. Self-Improve Integration (`daemon/selfimprove.py`)

Provides high-level functions:
- `trigger_proposal_generation(conn)` - Manual generation
- `run_self_improvement_cycle(conn, tg_client)` - Full cycle
- `get_pending_proposals(conn)` - List for display
- `approve_proposal/reject_proposal(conn, id)` - Status changes
- `schedule_improvement_loop(conn, tg_client, interval)` - Scheduling

## Integration with Orchestrator

The orchestrator's `main_loop` runs the improvement cycle hourly (configurable):

```python
# In main_loop
if now - last_improvement_cycle >= improvement_interval:
    result = await run_improvement_cycle(conn, client)
    last_improvement_cycle = now
```

## Configuration

| Setting | Default | Description |
|---------|---------|-------------|
| `improvement_loop_interval` | 3600s | Cycle frequency (seconds) |
| `improvement_loop_enabled` | 1 | Enable/disable loop |

Set via database flags:
```sql
INSERT INTO flags(k,v) VALUES('improvement_loop_interval', '1800'); -- 30 min
INSERT INTO flags(k,v) VALUES('improvement_loop_enabled', '1');
```

## Security

- All proposals create Notion cards in **Backlog** - owner must promote to To Do
- Code execution via opencode runs in isolated workspace
- Changes require verification (lint/typecheck/tests) before merge
- Protected paths still require `/approve` through existing approval flow
- No automatic pushes to main without owner review

## Testing

Run tests:
```bash
python -m pytest tests/test_self_improvement.py -v
```

All 12 R6 tests + 71 existing tests = 83 total passing.

## Example Workflow

1. **Generation** (automatic hourly or `/improve`):
   ```
   Detected 3 recurring "blocked:no-repo" errors in "Deploy Service" tasks
   → Creates proposal: "Fix recurring blocked:no-repo: Deploy Service"
   ```

2. **Notion Card** (Backlog):
   ```
   Title: [Improvement] Fix recurring blocked:no-repo: Deploy Service
   Status: Backlog
   Kind: bugfix | Priority: 🟠 High
   ```

3. **Owner Review** (promotes to To Do):
   - Reads description, checks diff hint
   - `/improve-approve 42` to approve

4. **Execution** (opencode):
   - Implements fix based on proposal spec
   - Runs lint/typecheck/tests
   - Updates proposal status to `reviewing`

5. **Verification & Merge**:
   - Loop verifies changes pass
   - Merges to main branch
   - Marks proposal `merged` with SHA

## Files

| File | Purpose |
|------|---------|
| `daemon/proposal_generator.py` | Proposal generation from multiple sources |
| `daemon/improvement_loop.py` | Lifecycle orchestration + Telegram commands |
| `daemon/db.py` | Proposal tables + CRUD functions |
| `daemon/selfimprove.py` | High-level integration functions |
| `daemon/orchestrator.py` | Main loop integration |
| `tests/test_self_improvement.py` | 12 tests for R6 components |