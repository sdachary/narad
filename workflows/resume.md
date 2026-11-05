# RESUME WORKFLOW (status: In Progress)

Card: {title} ({id})
Card description / remaining work: {desc}

You are resuming {title} (card {id}).

IMPORTANT: the repo working copy is ALREADY your current directory. Work in place;
never run git clone or copy the repo elsewhere - changes must land in this checkout.

1. `git status` + `git log --oneline -10` first: figure out exactly where the previous session stopped.
2. Read any checklist/comments on the card; do NOT redo already-done items.
3. State assumptions in the reply; if the card is ambiguous or a simpler approach exists, say so — do not guess silently.
4. Complete only the remaining items; keep the diff scoped to the card; match existing style; remove only orphans you created.
5. Done = the card's Verify:/Done: lines pass. Run the verify before and after; loop until green. No verify = propose one in the reply, never fake a pass.
6. Never push/merge without Telegram `/approve <id>`; the default branch is never editable from this run.
7. Summarize what was already done vs. what you finished.
