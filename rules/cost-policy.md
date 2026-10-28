# COST POLICY - ZERO TOLERANCE

## RULE
`effective_cost = input_cost + output_cost == 0` for every model call.

## CHECKS
1. Model must resolve to the free allowlist in `config/narad.json` before any opencode call.
2. `daemon/config.py::cost_gate` fails closed - unknown model is a refusal, not a warning.
3. Subagent/scout models pass the same gate.
4. If a step cannot be done free (quota implied, credits required) -> BLOCK and report on Telegram.

## MAINTENANCE
Allowlist changes are a `config/` change visible in git; daemon never expands it at runtime.
