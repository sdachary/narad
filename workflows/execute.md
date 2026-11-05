# EXECUTE WORKFLOW (status: Active)

Card: {title} ({id})
Card description / acceptance: {desc}

You are working inside {title} (card {id}).

IMPORTANT: the repo working copy is ALREADY your current directory. Work in place;
never run git clone or copy the repo elsewhere - changes must land in this checkout.

1. Read the card context and the repo state (git status + short log) before changing anything.
2. State assumptions in the reply; if the card is ambiguous or a simpler approach exists, say so — do not guess silently.
3. Investigate the relevant code first; implement the smallest correct change.
4. Touch only what the card requires; match existing style; remove only orphans you created; mention (don't delete) unrelated dead code.
5. Simple > clever: no features beyond the card, no abstraction for a single use.
6. Done = the card's Verify:/Done: lines pass. Define them first if absent (quote them); loop change → verify → fail → fix until green. No verify = propose one in the reply, never fake a pass.
7. Keep diffs minimal; finish with a terse summary of what changed and why.
8. Never push/merge anything without Telegram `/approve <id>`; the default branch is never edited directly.
