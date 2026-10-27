# COST POLICY - ZERO TOLERANCE

## RULE
`effective_cost = input_cost + output_cost == 0` for every call.

## ALLOWLIST
See agents/narad.md

## CHECKS
1. Model resolved from provider catalog -> confirm zero cost
2. Variant checked (some variants cost differently)
3. Subagent model must also pass
4. If `mcp-hub` or other remote tools require paid credits -> disable or block

## ENFORCEMENT
- Pre-task gate
- Pre-subagent gate
- On violation: `BLOCKERS/ASKS: Cost gate failed. Switched to allowlist or aborted.`
