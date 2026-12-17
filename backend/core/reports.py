"""
Dashboard, alerts and finance reports. Everything is scoped to the user's buildings
and calculated from records at request time.
"""

from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from django.db.models import Count, F, Q, Sum
from django.db.models.functions import TruncMonth

from audit.models import AuditLog
from operations.models import Expense, MaintenanceRequest, ReviewRequest
from properties.history import credited_this_month
from properties.models import Building
from tenancy.billing import add_months
from tenancy.models import Agreement, Payment, RentCharge

from .access import accessible_building_ids, scope_queryset
from .dates import last_n_months, month_range
from .metrics import annotate_balance, building_stats, portfolio_kpis, to_money

# ---- Alert thresholds (change here: one constant each) ------------------------
EXPIRING_WINDOWS = (30, 60, 90)          # days
LOW_OCCUPANCY_PCT = 75                   # building occupancy below this → underperforming
LOW_COLLECTION_PCT = 85                  # collection rate below this → underperforming
LOW_HEALTH_SCORE = 60                    # health score below this → underperforming
LARGE_EXPENSE_AED = Decimal("50000")     # single expense at or above this → alert
LARGE_EXPENSE_LOOKBACK_DAYS = 30
STALE_MAINTENANCE_DAYS = 7               # open longer than this → flagged
TREND_MONTHS = 6


def scoped_buildings(user):
    return scope_queryset(Building.objects.filter(is_active=True).order_by("code"), user, "id")


# ----------------------------------------------------------------------- trend
def monthly_trend(user, months=TREND_MONTHS, today=None):
    """Per month: rent due (charges), collected (payments), expenses, profit."""
    month_starts = last_n_months(months, today)
    start, end = month_starts[0], add_months(month_starts[-1], 1)

    def grouped(qs, date_field, building_lookup):
        qs = scope_queryset(qs, user, building_lookup).filter(**{f"{date_field}__gte": start,
                                                                  f"{date_field}__lt": end})
        return {row["m"]: row["t"] for row in
                qs.annotate(m=TruncMonth(date_field)).values("m").annotate(t=Sum("amount")).values("m", "t")}

    due = grouped(RentCharge.objects.all(), "due_date", "agreement__room__building")
    collected = grouped(Payment.objects.all(), "paid_on", "agreement__room__building")
    expenses = grouped(Expense.objects.all(), "date", "building")
    rows = []
    for m in month_starts:
        c, e = to_money(collected.get(m)), to_money(expenses.get(m))
        rows.append({"month": m.strftime("%Y-%m"), "label": m.strftime("%b %Y"), "due": to_money(due.get(m)),
                     "collected": c, "expenses": e, "profit": c - e})
    return rows


# ---------------------------------------------------------------------- alerts
def alerts(user, today, stats=None):
    """Lists for each alert type plus a flat, prioritised `items` list with drill-down links."""
    stats = stats if stats is not None else building_stats(scoped_buildings(user), today)
    items = []

    # overdue rent
    debtors = annotate_balance(scope_queryset(Agreement.objects.all(), user, "room__building"), today).filter(
        balance__gt=0).select_related("tenant", "room__building")
    overdue_count = debtors.count()
    overdue_total = to_money(debtors.aggregate(t=Sum("balance"))["t"])
    top_debtors = [{"agreement": a.pk, "tenant": a.tenant.full_name, "room": a.room.number,
                    "building": a.room.building.code, "building_id": a.room.building_id, "balance": a.balance}
                   for a in debtors.order_by("-balance")[:10]]
    for s in sorted(stats, key=lambda s: -s["outstanding"])[:3]:
        if s["outstanding"] > 0 and s["collection_rate"] < LOW_COLLECTION_PCT:
            items.append({"severity": "high", "type": "overdue", "building_id": s["id"],
                          "title": f"{s['code']}: AED {s['outstanding']:,.0f} outstanding",
                          "detail": f"Collection rate {s['collection_rate']}%",
                          "link": f"/payments?tab=overdue&building={s['id']}"})

    # agreements expiring
    active = scope_queryset(Agreement.objects.filter(status=Agreement.Status.ACTIVE, end_date__gte=today), user,
                            "room__building")
    expiring_counts = active.aggregate(**{f"within_{d}": Count("id", filter=Q(end_date__lte=today + timedelta(days=d)))
                                          for d in EXPIRING_WINDOWS})
    soonest = [{"agreement": a.pk, "tenant": a.tenant.full_name, "room": a.room.number,
                "building": a.room.building.code, "end_date": a.end_date, "days_left": (a.end_date - today).days}
               for a in active.filter(end_date__lte=today + timedelta(days=EXPIRING_WINDOWS[0]))
               .select_related("tenant", "room__building").order_by("end_date")[:20]]
    if expiring_counts[f"within_{EXPIRING_WINDOWS[0]}"]:
        items.append({"severity": "medium", "type": "expiring",
                      "title": f"{expiring_counts[f'within_{EXPIRING_WINDOWS[0]}']} agreements end within "
                               f"{EXPIRING_WINDOWS[0]} days",
                      "detail": "Plan renewals or re-letting",
                      "link": f"/agreements?expiring_within={EXPIRING_WINDOWS[0]}"})

    # vacant rooms
    vacant = [{"building_id": s["id"], "building": s["code"], "vacant": s["vacant_rooms"],
               "occupancy_rate": s["occupancy_rate"]} for s in sorted(stats, key=lambda s: -s["vacant_rooms"])]

    # unresolved maintenance
    open_mr = scope_queryset(MaintenanceRequest.objects.exclude(status="DONE"), user, "room__building")
    stale_cutoff = today - timedelta(days=STALE_MAINTENANCE_DAYS)
    urgent = [{"id": m.pk, "room": m.room.number, "building": m.room.building.code, "priority": m.priority,
               "status": m.status, "description": m.description, "days_open": (today - m.created_at.date()).days}
              for m in open_mr.filter(priority__in=["URGENT", "HIGH"]).select_related("room__building")
              .order_by("-priority", "created_at")[:10]]
    maint = {"open": open_mr.count(), "urgent_or_high": open_mr.filter(priority__in=["URGENT", "HIGH"]).count(),
             "stale": open_mr.filter(created_at__date__lt=stale_cutoff).count(), "items": urgent}
    if maint["urgent_or_high"]:
        items.append({"severity": "medium", "type": "maintenance",
                      "title": f"{maint['urgent_or_high']} urgent/high maintenance requests open",
                      "detail": f"{maint['stale']} open longer than {STALE_MAINTENANCE_DAYS} days",
                      "link": "/maintenance?open=true"})

    # underperforming buildings
    under = []
    for s in stats:
        reasons = []
        if s["occupancy_rate"] < LOW_OCCUPANCY_PCT:
            reasons.append(f"occupancy {s['occupancy_rate']}%")
        if s["collection_rate"] < LOW_COLLECTION_PCT:
            reasons.append(f"collection {s['collection_rate']}%")
        if s["health_score"] < LOW_HEALTH_SCORE:
            reasons.append(f"health score {s['health_score']}")
        if reasons:
            under.append({"building_id": s["id"], "building": s["code"], "name": s["name"], "reasons": reasons,
                          "health_score": s["health_score"]})
            items.append({"severity": "high", "type": "underperforming", "building_id": s["id"],
                          "title": f"{s['code']} {s['name']} is underperforming",
                          "detail": ", ".join(reasons).capitalize(), "link": f"/buildings/{s['id']}"})

    # significant expenses
    big = (scope_queryset(Expense.objects.all(), user, "building")
           .filter(amount__gte=LARGE_EXPENSE_AED, date__gte=today - timedelta(days=LARGE_EXPENSE_LOOKBACK_DAYS))
           .select_related("building").order_by("-amount"))
    large = [{"id": e.pk, "building": e.building.code, "building_id": e.building_id, "category": e.category,
              "amount": e.amount, "date": e.date, "description": e.description} for e in big[:10]]
    for e in large[:3]:
        items.append({"severity": "medium", "type": "large_expense", "building_id": e["building_id"],
                      "title": f"{e['building']}: AED {e['amount']:,.0f} {e['category'].lower()} expense",
                      "detail": e["description"], "link": f"/expenses?building={e['building_id']}"})

    order = {"high": 0, "medium": 1, "low": 2}
    items.sort(key=lambda i: order[i["severity"]])
    return {
        "thresholds": {"expiring_windows": EXPIRING_WINDOWS, "low_occupancy_pct": LOW_OCCUPANCY_PCT,
                       "low_collection_pct": LOW_COLLECTION_PCT, "low_health_score": LOW_HEALTH_SCORE,
                       "large_expense_aed": LARGE_EXPENSE_AED},
        "items": items,
        "overdue": {"count": overdue_count, "total": overdue_total, "top": top_debtors},
        "expiring": {**expiring_counts, "soonest": soonest},
        "vacant": {"total": sum(v["vacant"] for v in vacant), "by_building": vacant},
        "maintenance": maint,
        "underperforming": under,
        "large_expenses": large,
    }


# ------------------------------------------------------------------- dashboard
def managers_performance(stats, today):
    """
    Owner view: figures grouped by the manager responsible for each building now. `credited_this_month` instead
    credits each payment this month to whoever managed the building on its payment date (assignment history).
    """
    credited = credited_this_month(today)
    groups = defaultdict(list)
    for s in stats:
        groups[(s["manager"], s["manager_name"] or "Unassigned")].append(s)
    rows = []
    for (manager_id, name), items in groups.items():
        k = portfolio_kpis(items)
        rows.append({
            "manager": manager_id, "manager_name": name, "buildings": [s["code"] for s in items],
            "total_rooms": k["total_rooms"], "occupancy_rate": k["occupancy_rate"],
            "collection_rate": k["collection_rate"], "outstanding": k["outstanding"],
            "collected_this_month": k["collected_this_month"], "expenses_this_month": k["expenses_this_month"],
            "operating_profit": k["operating_profit"], "open_maintenance": k["open_maintenance"],
            "avg_health_score": round(sum(s["health_score"] for s in items) / len(items)),
            "credited_this_month": credited.get(manager_id, 0.0),
        })
    return sorted(rows, key=lambda r: r["manager_name"])


def dashboard(user, today):
    stats = building_stats(scoped_buildings(user), today)
    ids = accessible_building_ids(user)
    activity = AuditLog.objects.select_related("user", "building")
    if ids is not None:
        activity = activity.filter(Q(building_id__in=ids) | Q(user=user))
    reviews = scope_queryset(ReviewRequest.objects.select_related("building", "submitted_by"), user, "building")
    alert_data = alerts(user, today, stats)
    return {
        "as_of": today,
        "kpis": portfolio_kpis(stats),
        "buildings": stats,
        "managers": managers_performance(stats, today) if user.is_owner else [],
        "trend": monthly_trend(user, today=today),
        "alerts": alert_data["items"],
        "alert_counts": {
            "overdue_tenants": alert_data["overdue"]["count"],
            "expiring_30": alert_data["expiring"][f"within_{EXPIRING_WINDOWS[0]}"],
            "open_maintenance": alert_data["maintenance"]["open"],
            "underperforming": len(alert_data["underperforming"]),
            "large_expenses": len(alert_data["large_expenses"]),
        },
        "pending_reviews": [
            {"id": r.pk, "building": r.building.code, "kind": r.kind, "title": r.title, "amount": r.amount,
             "submitted_by": r.submitted_by.get_full_name(), "created_at": r.created_at}
            for r in reviews.filter(status=ReviewRequest.Status.PENDING).order_by("-created_at")[:5]
        ],
        "recent_activity": [
            {"id": a.pk, "action": a.action, "user": a.user.get_full_name() if a.user else None,
             "building": a.building.code if a.building else None, "details": a.details, "created_at": a.created_at}
            for a in activity.exclude(action="LOGIN").order_by("-created_at")[:10]
        ],
    }


# --------------------------------------------------------------------- finance
def finance(user, month, today):
    """Revenue vs expenses: monthly trend + per-building P&L and expense mix for one month."""
    start, end = month_range(month)
    buildings = list(scoped_buildings(user).select_related("manager"))

    def by_building(qs, date_field, building_lookup):
        qs = scope_queryset(qs, user, building_lookup).filter(**{f"{date_field}__gte": start,
                                                                  f"{date_field}__lt": end})
        return {r["b"]: r["t"] for r in qs.values(b=F(building_lookup)).annotate(t=Sum("amount")).values("b", "t")}

    due = by_building(RentCharge.objects.all(), "due_date", "agreement__room__building")
    collected = by_building(Payment.objects.all(), "paid_on", "agreement__room__building")
    expenses = by_building(Expense.objects.all(), "date", "building")
    rows = []
    for b in buildings:
        c, e, d = to_money(collected.get(b.id)), to_money(expenses.get(b.id)), to_money(due.get(b.id))
        rows.append({"building_id": b.id, "building": b.code, "name": b.name,
                     "manager_name": b.manager.get_full_name() if b.manager else None,
                     "due": d, "collected": c, "expenses": e, "profit": c - e,
                     "margin_pct": round(float((c - e) / c * 100), 1) if c else None})
    cats = (scope_queryset(Expense.objects.filter(date__gte=start, date__lt=end), user, "building")
            .values("category").annotate(total=Sum("amount")).order_by("-total"))
    totals = {k: sum((r[k] for r in rows), Decimal(0)) for k in ("due", "collected", "expenses", "profit")}
    return {"month": month.strftime("%Y-%m"), "label": month.strftime("%B %Y"), "totals": totals,
            "buildings": rows, "expense_categories": list(cats), "trend": monthly_trend(user, today=today)}
