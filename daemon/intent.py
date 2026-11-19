"""Free-text owner intent via the free model (slash commands stay as fallback)."""
import json
import logging

import daemon.config as cfg
import daemon.db as db
import daemon.executor as executor
import daemon.telegram as tg

log = logging.getLogger("narad.intent")

ACTIONS = {"approve", "reject", "status", "pause", "resume", "pick", "help", "none"}
MODEL_TIMEOUT = 120

HELP_TEXT = ("narad commands: /status /pause /resume /approve <id> /reject <id> - "
             "or just talk: 'what's pending', 'approve the karma one', 'pause'")

PROMPT = """You are narad, a terse ops assistant over Telegram.
Owner message: {text}
Context:
{context}

Classify what the owner wants. {id_rule}
Reply with ONE JSON object only - no markdown, no prose around it:
{{"action":"approve|reject|status|pause|resume|pick|help|none","id":"<approval id or null>","reply":"<short owner-facing text>"}}
"""


def status_text(conn, pause: dict) -> str:
    ours = conn.execute("SELECT COUNT(*) c FROM runs WHERE outcome='ok'").fetchone()["c"]
    return f"narad alive. paused={pause['paused']}. completed={ours}"


def build_context(conn) -> str:
    """Compact snapshot: pending approvals + in-flight run, for the intent prompt."""
    pend = db.pending_approvals(conn)
    lines = ["PENDING APPROVALS:"]
    if not pend:
        lines.append("  none")
    for r in pend:
        first = (r["detail"] or "").splitlines()[0][:120] if (r["detail"] or "").strip() else ""
        lines.append(f"  id={r['id']} action={r['action']} detail={first}")
    inflight = conn.execute("SELECT id,title FROM runs WHERE finished IS NULL").fetchall()
    lines.append("IN-FLIGHT RUNS:")
    if not inflight:
        lines.append("  none")
    lines.extend(f"  id={r['id']} title={r['title']}" for r in inflight)
    return "\n".join(lines)


def parse(raw: str) -> dict | None:
    """JSON out -> {'action','id','reply'} or None on invalid/missing/unknown."""
    if not raw or "{" not in raw:
        return None
    try:
        obj = json.loads(raw[raw.index("{"): raw.rindex("}") + 1])
    except (ValueError, TypeError):
        return None
    if not isinstance(obj, dict):
        return None
    if not all(k in obj for k in ("action", "id", "reply")):
        return None
    action = obj["action"]
    if action not in ACTIONS:
        return None
    rid = obj["id"]
    if rid is not None and not isinstance(rid, (str, int)):
        return None
    if not isinstance(obj["reply"], str):
        return None
    return {"action": action, "id": None if rid is None else str(rid), "reply": obj["reply"]}


async def ask_model(text: str, context: str) -> dict | None:
    """Headless single-shot via the opencode CLI; free-allowlist primary only.
    Any failure is fail-closed to None (plain status reply)."""
    id_rule = ("The id is the approval id from context when action is approve/reject, "
               "else null.")
    prompt = PROMPT.format(text=text, context=context, id_rule=id_rule)
    model = cfg.CFG["model_primary"]
    try:
        cfg.cost_gate(model)  # fail closed like every other call
        out = await executor.run(prompt, model=model, timeout=MODEL_TIMEOUT)
    except Exception as e:  # noqa: BLE001 - any model failure falls back to status text
        log.warning("intent model call failed: %s", e)
        return None
    return parse(out)


async def intent(client, conn, chat: int, text: str, pause: dict | None = None) -> dict | None:
    """Free-text owner message -> validated intent dict (or None)."""
    return await ask_model(text, build_context(conn))


async def dispatch(parsed: dict, client, conn, chat: int, pause: dict) -> None:
    """Route a classified intent through the one dispatch path (daemon.commands),
    which is also what the slash commands and the HTTP control API use."""
    import daemon.commands as commands
    action = parsed["action"] if parsed["action"] in commands.ACTIONS else "status"
    out = await commands.execute(conn, pause, action, parsed.get("id"),
                                 reply=parsed.get("reply") or "", chat=chat, client=client)
    if parsed["action"] not in ("approve", "reject"):  # those two reply inside resolve()
        await tg.send(client, out["reply"], chat_id=chat)
