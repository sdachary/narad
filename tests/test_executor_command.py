from daemon.executor import Command


def test_command_plan_is_structured():
    cmd = Command(("git", "status", "--short"), cwd="/tmp", timeout=30)
    plan = cmd.plan()
    assert plan["command"] == "git status --short"
    assert plan["cwd"] == "/tmp" and plan["timeout"] == 30
    assert "dry-run" in plan["note"]


def test_command_describe_quotes_spaces():
    cmd = Command(("echo", "hello world"))
    assert cmd.describe() == "echo 'hello world'"
