from datetime import date

from django.utils import timezone

from tenancy.billing import add_months


def today() -> date:
    """Business date in Dubai time (settings.TIME_ZONE)."""
    return timezone.localdate()


def month_range(d: date) -> tuple[date, date]:
    """[first day of d's month, first day of next month)"""
    start = d.replace(day=1)
    return start, add_months(start, 1)


def last_n_months(n: int, ref: date | None = None) -> list[date]:
    """First days of the last n months, oldest first, including ref's month."""
    start = (ref or today()).replace(day=1)
    return [add_months(start, -k) for k in range(n - 1, -1, -1)]


def parse_month(value: str | None) -> date:
    """'2026-12' → date(2026, 12, 1); missing/invalid → current month."""
    if value:
        try:
            year, month = (int(x) for x in value.split("-")[:2])
            return date(year, month, 1)
        except (ValueError, TypeError):
            pass
    return today().replace(day=1)
