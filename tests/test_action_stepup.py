"""U6: step-up nonce is single-use, expiring, and paired with explicit CONFIRM."""
import time

import pytest
from fastapi import HTTPException

from daemon import api


@pytest.fixture(autouse=True)
def _clear_nonces():
    api._action_nonces.clear()
    yield
    api._action_nonces.clear()


def test_nonce_single_use():
    nonce = api._new_action_nonce()
    assert api._consume_action_nonce(nonce) is True
    assert api._consume_action_nonce(nonce) is False


def test_nonce_expiry():
    nonce = api._new_action_nonce()
    api._action_nonces[nonce] = time.time() - 1
    assert api._consume_action_nonce(nonce) is False
    assert nonce not in api._action_nonces


def test_missing_nonce_rejected():
    assert api._consume_action_nonce(None) is False
    assert api._consume_action_nonce("") is False


def test_require_stepup_enforces_confirm_and_nonce():
    nonce = api._new_action_nonce()
    api._require_stepup({"confirm": "CONFIRM", "nonce": nonce})  # consumes it
    with pytest.raises(HTTPException) as exc:
        api._require_stepup({"confirm": "CONFIRM", "nonce": nonce})
    assert exc.value.status_code == 403
    with pytest.raises(HTTPException) as exc:
        api._require_stepup({"confirm": "no", "nonce": api._new_action_nonce()})
    assert exc.value.status_code == 403


def test_old_nonces_pruned_on_issue():
    api._action_nonces["stale"] = time.time() - 10
    api._new_action_nonce()
    assert "stale" not in api._action_nonces
