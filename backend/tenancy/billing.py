"""Rent schedule helpers, shared by onboarding, renewal and the demo seed."""

import calendar
from datetime import date
from decimal import Decimal

MONTHS_PER_PERIOD = {"MONTHLY": 1, "QUARTERLY": 3, "YEARLY": 12}


def add_months(d: date, months: int) -> date:
    """Same day N months later, clamped to the month's last day (31 Jan + 1 = 28/29 Feb)."""
    month_index = d.month - 1 + months
    year = d.year + month_index // 12
    month = month_index % 12 + 1
    day = min(d.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def charge_schedule(start_date: date, end_date: date, frequency: str, rent_amount: Decimal):
    """(due_date, amount) for every rent period in the agreement term, due at the start of each period."""
    step = MONTHS_PER_PERIOD[frequency]
    k = 0
    while True:
        due = add_months(start_date, k * step)
        if due > end_date:
            break
        yield due, rent_amount
        k += 1


def monthly_equivalent(rent_amount: Decimal, frequency: str) -> Decimal:
    """Rent per period converted to a monthly figure (quarterly / 3, yearly / 12)."""
    return (Decimal(rent_amount) / MONTHS_PER_PERIOD[frequency]).quantize(Decimal("0.01"))
