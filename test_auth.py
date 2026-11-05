"""Control-API token gate: fail-closed when unset, constant-time when set."""
import os
import sys

from daemon import auth

os.environ.pop("NARAD_API_TOKEN", None)
assert auth.token() == "", "unset token must read as empty"
assert auth.check("Bearer anything") is False, "unset token must never pass"

os.environ["NARAD_API_TOKEN"] = "s3cret-value"
assert auth.check("Bearer s3cret-value") is True
assert auth.check("bearer s3cret-value") is True, "scheme compare is case-insensitive"
assert auth.check("Bearer wrong") is False
assert auth.check("s3cret-value") is False, "bare token without Bearer is refused"
assert auth.check("Basic s3cret-value") is False
assert auth.check(None) is False
assert auth.check("Bearer ") is False
assert len(auth.token()) == 12
sys.stdout.write("test_auth: 10 assertions OK\n")
