"""Raw SQL avg() returns Decimal. Points must still mix with rollup floats (regression test)."""

from datetime import UTC, datetime
from decimal import Decimal

from app.services.analytics import _point_from_row, summarize

HOUR = datetime(2026, 6, 1, 10, tzinfo=UTC)


def test_decimal_values_become_floats():
    point = _point_from_row((HOUR, 4, 0, Decimal("106.25"), 100.0, None, Decimal("130")))
    assert isinstance(point.avg_ms, float)
    assert point.p95_ms is None
    assert isinstance(point.p99_ms, float)


def test_summary_mixes_rollup_floats_and_raw_decimals():
    from_rollup = _point_from_row((HOUR, 4, 0, 100.0, 100.0, 120.0, 130.0))
    from_raw = _point_from_row((HOUR.replace(hour=11), 4, 0, Decimal("200"), 200.0, 220.0, 230.0))
    summary = summarize([from_rollup, from_raw])
    assert summary.avg_ms == 150.0
