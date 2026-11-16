"""Collider metrics are derived from real runs, not hardcoded zeros."""
from types import SimpleNamespace

from daemon.api import collider_metrics


def run(status, outcome=None, details=None):
    return SimpleNamespace(status=status, outcome=outcome, details=details)


def test_station_buckets_and_totals():
    runs = [
        run("queued"), run("running"), run("running", details={"station": 3}),
        run("finished", "ok"), run("finished", "fail"), run("finished", "success"),
    ]
    stations, totals = collider_metrics(runs)
    assert stations[1] == 1
    assert stations[2] == 1
    assert stations[3] == 2
    assert stations[5] == 3
    assert totals == {"pushed": 2, "failed": 1}


def test_empty_runs():
    stations, totals = collider_metrics([])
    assert stations == [0] * 6
    assert totals == {"pushed": 0, "failed": 0}
