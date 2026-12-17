"""
Credit by tenure: each payment is credited to whoever managed its building on the payment date.

A period covers the dates [start date, end date) in local time. A payment made on the day of a switch goes to
the incoming manager, and every payment falls into exactly one period.
"""

from datetime import date, timedelta

from django.db.models import Count, DecimalField, IntegerField, OuterRef, Subquery, Sum, Value
from django.db.models.functions import Coalesce, Greatest, Least, TruncDate

from tenancy.models import Payment

from .models import BuildingAssignment

FAR_FUTURE = date(9999, 12, 31)


def with_credit(periods, date_from: date | None = None, date_to: date | None = None):
    """
    Annotate assignment periods with `collected` and `payments`: the building's payments made during the period,
    optionally clipped to [date_from, date_to] (both inclusive). One query, whatever the number of periods.
    """
    lower = TruncDate("started_at")
    upper = Coalesce(TruncDate("ended_at"), Value(FAR_FUTURE))
    if date_from:
        lower = Greatest(lower, Value(date_from))
    if date_to:
        upper = Least(upper, Value(date_to + timedelta(days=1)))
    periods = periods.annotate(credit_from=lower, credit_until=upper)
    payments = Payment.objects.filter(agreement__room__building=OuterRef("building"), paid_on__gte=OuterRef("credit_from"),
                                      paid_on__lt=OuterRef("credit_until")).order_by().values("agreement__room__building")
    money = DecimalField(max_digits=14, decimal_places=2)
    return periods.annotate(
        collected=Coalesce(Subquery(payments.annotate(t=Sum("amount")).values("t"), output_field=money), Value(0, output_field=money)),
        payments=Coalesce(Subquery(payments.annotate(n=Count("id")).values("n"), output_field=IntegerField()), Value(0)),
    )


def serialize_period(p, today: date) -> dict:
    start = p.started_at
    end = p.ended_at
    return {
        "id": p.id,
        "building": p.building_id,
        "building_code": p.building.code,
        "building_name": p.building.name,
        "manager": p.manager_id,
        "manager_name": p.manager.get_full_name() if p.manager else None,
        "started_at": start,
        "ended_at": end,
        "current": end is None,
        "days": ((end.date() if end else today) - start.date()).days + (0 if end else 1),
        "assigned_by": p.assigned_by.get_full_name() if p.assigned_by else None,
        "collected": float(p.collected),
        "payments": p.payments,
    }


def periods_qs():
    return BuildingAssignment.objects.select_related("building", "manager", "assigned_by")


def credited_this_month(today: date) -> dict:
    """{manager_id or None: amount} for payments this month, credited by tenure (all buildings)."""
    month_start = today.replace(day=1)
    rows = with_credit(periods_qs().exclude(ended_at__date__lt=month_start), month_start, today)
    totals: dict = {}
    for p in rows:
        totals[p.manager_id] = totals.get(p.manager_id, 0.0) + float(p.collected)
    return totals
