"""Self-check for the repo resolver (card 40958aef). Run: python3 test_resolver.py
No network: resolution reads only task text + config/narad.json + this repo's git remote."""
import daemon.executor as ex

REG = ex.registry()
assert set(REG) == {"karma", "fno", "prayog", "vishwakarma", "narad", "sampada",
                    "udhyam", "portfolio"}, REG
assert all(v.startswith("git@github.com:sdachary/") and v.endswith(".git")
           for v in REG.values()), REG

# desc-only: full ssh url on a Repo: line
t, d = "Some card", "Repo: git@github.com:sdachary/fno.git\nDo the thing."
assert ex.resolve_repos(t, d) == ["fno"]

# desc-only shorthand: bare registry name on a Repo: line
assert ex.resolve_repos(t, "Repo: fno\nDo the thing.") == ["fno"]

# title-only: no Repo: line, work-area named in the title only
assert ex.resolve_repos("Optimize prayog's smaller crates", "no repo link here") == ["prayog"]

# multi-line desc: several Repo: lines -> several work-areas, order kept
d = "Repo: sampada\ncleanup first\nRepo: git@github.com:sdachary/narad.git"
assert ex.resolve_repos(t, d) == ["sampada", "narad"]

# no-repo: nothing anywhere
assert ex.resolve_repos("Misc chores", "nothing repoish at all") == []

# card-under-execution rule: 'Repo:' lines are authoritative - registry-looking
# prose in title/text (all eight named below) is ignored, result is exactly one
CARD_TEXT = ("repo registry + multi-repo cards ... karma, fno, prayog, vishwakarma, "
             "sampada, udhyam, portfolio named in prose ...\n"
             "Repo: git@github.com:sdachary/narad.git")
assert ex.resolve_repos("narad", CARD_TEXT) == ["narad"]

# repo_url maps registry key -> the seeded ssh remote
assert ex.repo_url("narad") == REG["narad"]

print("test_resolver: all assertions passed")
