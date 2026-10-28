# RESUME WORKFLOW (status: In Progress)

Card: {title} ({id})
Card description / remaining work: {desc}

You are resuming {title} (card {id}).

1. `git status` + `git log --oneline -10` first: figure out exactly where the previous session stopped.
2. Read any checklist/comments on the card; do NOT redo already-done items.
3. Complete only the remaining items; keep the diff scoped.
4. Verify (lint/tests) and summarize what was already done vs. what you finished.
