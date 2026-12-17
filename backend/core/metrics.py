"""
All business figures are calculated here from the underlying records
(rooms, agreements, rent charges, payments, expenses). Nothing is stored as a total.

Definitions (also in the README):
  occupancy rate         = occupied rooms / total rooms
  expected monthly income= sum of ACTIVE agreements' rent converted to monthly
                           (quarterly / 3, yearly / 12)
  balance (per agreement)= rent charges due on or before today - payments received
  outstanding            = sum of positive balances (one tenant's credit never hides another's arrears)
  collection rate        = 1 - outstanding / rent due in the last 90 days
                           (recent performance; lifetime totals would hide new arrears)
  collected (month)      = payments received in the month
  operating profit       = collected (month) - expenses (month)
  health score (0-100)   = 50% occupancy + 35% collection rate + 15% (1 - expense ratio)
                           where expense ratio = month expenses / expected monthly income
"""

from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from django.db.models import Case, Count, DecimalField, F, IntegerField, OuterRef, Q, Subquery, Sum, Value, When
from django.db.models.functions import Coalesce

from operations.models import Expense
from properties.models import Room
from tenancy.models import Agreement, Payment, RentCharge

from .dates import month_range

COLLECTION_WINDOW_DAYS = 90
MONEY = DecimalField(max_digits=14, decimal_places=2)
ZERO = Value(Decimal("0.00"), output_field=MONEY)

MONTHLY_RENT = Case(
    When(frequency=Agreement.Frequency.QUARTERLY, then=F("rent_amount") / 3),
    When(frequency=Agreement.Frequency.YEARLY, then=F("rent_amount") / 12),
    default=F("rent_amount"),
    output_field=MONEY,
)


def _sum(qs, group_field: str, value):
    """Correlated subquery: SUM(value) of qs grouped by group_field (filtered by OuterRef), 0 if none."""
    sub = qs.values(group_field).annotate(t=Sum(value)).values("t")[:1]
    return Coalesce(Subquery(sub, output_field=MONEY), ZERO)


def _count(qs, group_field: str):
    sub = qs.values(group_field).annotate(c=Count("pk")).values("c")[:1]
    return Coalesce(Subquery(sub, output_field=IntegerField()), Value(0))


def to_money(x) -> Decimal:
    return Decimal(x or 0).quantize(Decimal("0.01"))


# --------------------------------------------------------------------- agreements
def annotate_balance(qs, today):
    """Adds charged_to_date, paid_to_date and balance to an Agreement queryset (all in SQL)."""
    return qs.annotate(
        charged_to_date=_sum(
            RentCharge.objects.filter(agreement=OuterRef("pk"), due_date__lte=today), "agreement", "amount"
        ),
        paid_to_date=_sum(Payment.objects.filter(agreement=OuterRef("pk")), "agreement", "amount"),
    ).annotate(balance=F("charged_to_date") - F("paid_to_date"))


def oldest_unpaid_due_dates(agreement_ids, paid_by_agreement: dict, today) -> dict:
    """
    Payments are applied to the oldest charges first (FIFO). Returns {agreement_id: due date of the
    oldest charge that is still not fully paid}. Used for "days overdue" on one page of results.
    """
    remaining = {aid: Decimal(paid_by_agreement.get(aid) or 0) for aid in agreement_ids}
    result = {}
    charges = (RentCharge.objects.filter(agreement_id__in=agreement_ids, due_date__lte=today)
               .order_by("agreement_id", "due_date").values_list("agreement_id", "due_date", "amount"))
    for aid, due, amount in charges:
        if aid in result:
            continue
        if remaining[aid] >= amount:
            remaining[aid] -= amount
        else:
            result[aid] = due
    return result


def outstanding_by_building(building_ids, today) -> dict:
    """{building_id: sum of positive agreement balances}. One SQL query returning only debtors."""
    debtors = (annotate_balance(Agreement.objects.filter(room__building_id__in=building_ids), today)
               .filter(balance__gt=0).values_list("room__building_id", "balance"))
    totals = defaultdict(Decimal)
    for building_id, balance in debtors:
        totals[building_id] += balance
    return totals


# ---------------------------------------------------------------------- buildings
def annotate_building_stats(qs, today):
    """Room counts and money figures per building, each as a correlated subquery (no row multiplication)."""
    m_start, m_end = month_range(today)
    rooms = Room.objects.filter(building=OuterRef("pk"))
    agreements_in = {"agreement__room__building": OuterRef("pk")}
    return qs.annotate(
        total_rooms=_count(rooms, "building"),
        occupied_rooms=_count(rooms.filter(status=Room.Status.OCCUPIED), "building"),
        available_rooms=_count(rooms.filter(status=Room.Status.AVAILABLE), "building"),
        reserved_rooms=_count(rooms.filter(status=Room.Status.RESERVED), "building"),
        maintenance_rooms=_count(rooms.filter(status=Room.Status.MAINTENANCE), "building"),
        expected_monthly_income=_sum(
            Agreement.objects.filter(room__building=OuterRef("pk"), status=Agreement.Status.ACTIVE),
            "room__building", MONTHLY_RENT,
        ),
        due_last_90_days=_sum(RentCharge.objects.filter(due_date__gt=today - timedelta(days=COLLECTION_WINDOW_DAYS),
                                                        due_date__lte=today, **agreements_in),
                              "agreement__room__building", "amount"),
        due_this_month=_sum(RentCharge.objects.filter(due_date__gte=m_start, due_date__lt=m_end, **agreements_in),
                            "agreement__room__building", "amount"),
        collected_this_month=_sum(Payment.objects.filter(paid_on__gte=m_start, paid_on__lt=m_end, **agreements_in),
                                  "agreement__room__building", "amount"),
        expenses_this_month=_sum(Expense.objects.filter(building=OuterRef("pk"), date__gte=m_start, date__lt=m_end),
                                 "building", "amount"),
        open_maintenance=Coalesce(Subquery(
            Room.objects.filter(building=OuterRef("pk"), maintenance__status__in=["OPEN", "IN_PROGRESS"])
            .values("building").annotate(c=Count("maintenance")).values("c")[:1],
            output_field=IntegerField()), Value(0)),
    )


def collection_rate(outstanding, due_recent) -> float:
    """Share of the recent rent roll that has been collected (0..1)."""
    if not due_recent:
        return 1.0
    return max(0.0, 1 - float(outstanding / due_recent))


# Health score scales: a part scores 0 at or below its floor and full marks at its target.
# Raw percentages would barely move (82% collected would still score 82/100 on that part),
# so a building with serious arrears could look green.
OCCUPANCY_FLOOR, OCCUPANCY_TARGET = 0.50, 0.95
COLLECTION_FLOOR, COLLECTION_TARGET = 0.70, 1.00


def _scaled(value: float, floor: float, target: float) -> float:
    return min(max((value - floor) / (target - floor), 0.0), 1.0)


def health_score(occupancy: float, collection: float, expense_ratio: float) -> int:
    """0-100: 50% occupancy + 35% collection + 15% (1 - expenses / expected income). Red < 60, amber < 80."""
    return round(100 * (0.50 * _scaled(occupancy, OCCUPANCY_FLOOR, OCCUPANCY_TARGET)
                        + 0.35 * _scaled(collection, COLLECTION_FLOOR, COLLECTION_TARGET)
                        + 0.15 * (1 - min(max(expense_ratio, 0), 1))))


def building_stats(buildings_qs, today) -> list[dict]:
    """Stats for each building, as plain dicts (used by the buildings list, dashboard and reports)."""
    rows = list(annotate_building_stats(buildings_qs.select_related("manager"), today))
    outstanding = outstanding_by_building([b.id for b in rows], today)
    result = []
    for b in rows:
        total = b.total_rooms or 0
        occupancy = b.occupied_rooms / total if total else 0.0
        owed = outstanding.get(b.id, Decimal(0))
        collection = collection_rate(owed, b.due_last_90_days)
        expected = b.expected_monthly_income or Decimal(0)
        expense_ratio = float(b.expenses_this_month / expected) if expected else 0.0
        result.append({
            "id": b.id,
            "code": b.code,
            "name": b.name,
            "area": b.area,
            "floors": b.floors,
            "manager": b.manager_id,
            "manager_name": b.manager.get_full_name() if b.manager else None,
            "total_rooms": total,
            "occupied_rooms": b.occupied_rooms,
            "vacant_rooms": b.available_rooms,
            "reserved_rooms": b.reserved_rooms,
            "maintenance_rooms": b.maintenance_rooms,
            "occupancy_rate": round(occupancy * 100, 1),
            "expected_monthly_income": to_money(expected),
            "due_this_month": to_money(b.due_this_month),
            "collected_this_month": to_money(b.collected_this_month),
            "outstanding": to_money(outstanding.get(b.id, 0)),
            "collection_rate": round(collection * 100, 1),
            "due_last_90_days": to_money(b.due_last_90_days),
            "expenses_this_month": to_money(b.expenses_this_month),
            "operating_profit": to_money(b.collected_this_month - b.expenses_this_month),
            "open_maintenance": b.open_maintenance,
            "health_score": health_score(occupancy, collection, expense_ratio),
        })
    return result


def portfolio_kpis(stats: list[dict]) -> dict:
    """Portfolio totals = sums of the per-building figures (so every KPI drills down to buildings)."""
    def total(key):
        return sum((s[key] for s in stats), Decimal(0) if isinstance(stats[0][key], Decimal) else 0) if stats else 0

    rooms = total("total_rooms")
    occupied = total("occupied_rooms")
    return {
        "buildings": len(stats),
        "total_rooms": rooms,
        "occupied_rooms": occupied,
        "vacant_rooms": total("vacant_rooms"),
        "reserved_rooms": total("reserved_rooms"),
        "maintenance_rooms": total("maintenance_rooms"),
        "occupancy_rate": round(occupied / rooms * 100, 1) if rooms else 0.0,
        "expected_monthly_income": total("expected_monthly_income"),
        "due_this_month": total("due_this_month"),
        "collected_this_month": total("collected_this_month"),
        "outstanding": total("outstanding"),
        "collection_rate": round(collection_rate(total("outstanding"), total("due_last_90_days")) * 100, 1),
        "expenses_this_month": total("expenses_this_month"),
        "operating_profit": total("operating_profit"),
        "open_maintenance": total("open_maintenance"),
    }
