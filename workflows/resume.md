# RESUME WORKFLOW (status: In Progress)

Card: {title} ({id})
Card description / remaining work: {desc}

You are resuming {title} (card {id}).

IMPORTANT: the repo working copy is ALREADY your current directory. Work in place;
never run git clone or copy the repo elsewhere - changes must land in this checkout.

1. `git status` + `git log --oneline -10` first: figure out exactly where the previous session stopped.
2. Read any checklist/comments on the card; do NOT redo already-done items.
3. Complete only the remaining items; keep the diff scoped.
4. Verify (lint/tests) and summarize what was already done vs. what you finished.
