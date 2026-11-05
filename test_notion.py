"""The Status vocabulary (pure functions, no network).

The board once carried BOTH "Todo" and "To Do". The daemon matched one spelling
exactly, so the card in the other column was invisible to every poll - it looked
like a Todo to the owner and like nothing at all to narad. These checks pin the
canonicalisation so that class of drift cannot come back quietly.
"""
from daemon.notion import canonical_status, status_matches

# one canonical spelling per meaning
assert canonical_status("Todo") == "To Do"
assert canonical_status("To Do") == "To Do"
assert canonical_status("todo") == "To Do"
assert canonical_status("TO DO") == "To Do"
assert canonical_status("To  Do") == "To Do"          # stray whitespace
assert canonical_status(" In Progress ") == "In Progress"
assert canonical_status("active") == "Active"
assert canonical_status("done") == "Done"
assert canonical_status("won't do") == "Won't Do"
assert canonical_status("Backlog") == "Backlog"

# unknown names pass through untouched (Hygiene is a workflow, not a board option)
assert canonical_status("Hygiene") == "Hygiene"
assert canonical_status("") == ""

# matching ignores case, spacing and the Todo/To Do split
assert status_matches(["to do"], "To Do")
assert status_matches(["to do"], "Todo")
assert status_matches(["To Do"], "todo")
assert status_matches(["in progress"], "In Progress")
assert status_matches(["active"], "Active")
assert status_matches(["done"], "Done")

# and still refuses the wrong column
assert not status_matches(["to do"], "Backlog")
assert not status_matches(["to do"], "Done")
assert not status_matches(["to do"], "In Progress")
assert not status_matches(["done"], "Won't Do")
assert not status_matches(["active"], "To Do")

print("test_notion: all assertions OK")
