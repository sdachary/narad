# CLAUDE.md — narad working contract

Merged from the generic coding guidelines with this repo's own rules. Keep it short;
zero-quota executors on the cards must be able to act on every line.

## Think before coding

- State assumptions in the report, don't hide them. If the card is ambiguous, say the
  "Cannot be done without your answer: X / Y / Z" in the reply — never guess silently.
- If a simpler approach exists, take it and say why in one line.
- If the task is unclear, stop and ask on Telegram; don't invent scope.

## Simplicity first

- No features beyond the card. No "configurability" that wasn't asked for.
- No abstraction for a single use. Delete what isn't needed; minimum that works.
- If a 50-line change would be 200, rewrite it.

## Surgical changes

- Touch only what the card touches. Every changed line traces to the card.
- Match existing style; clean up only orphans your change created (imports/vars/fns).
- Unrelated dead code: mention it, don't delete it.
- Keep diffs minimal; one purpose per file.

## Goal-driven execution

- The card's `Verify:`/`Done:` lines are the definition of done.
- Loop: change → run verify → fail → fix → verify again. Do not declare victory before
  verify passes.
- If the card has no verify, propose one in the reply ("suggested verify: <cmd>") and say
  it was not run — never fake a pass.

## narad-specific (non-negotiable)

- `git push` / merge / anything irreversible happens only after `/approve <id>` on Telegram.
- The default branch is untouched: branch push is `narad/<card-id>`; merge via the merge window.
- `daemon/`, `rules/`, `config/`, `workflows/` are protected paths; diffs get reviewed.
- Tests exist for the daemon — run the file's tests before and after any daemon change.
- Free-allowlist gate before every opencode call; quota dry → block, never spend.
