"""
The assistant's tools: read-only lookups that run AS THE SIGNED-IN USER.

Claude never touches the database. It can only call these functions, and every one of them goes through the
same scoping as the API (scoped_buildings / scope_queryset), so a manager asking about another manager's
building gets "not available to you", exactly like the 403 on the API. Nothing here writes.
"""

import json
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Max, OuterRef, Q, Subquery

from core.access import scope_queryset
from core.dates import parse_month, today
from core.metrics import annotate_balance, building_stats, oldest_unpaid_due_dates, portfolio_kpis
from core.reports import finance, managers_performance, monthly_trend, scoped_buildings
from operations.models import MaintenanceRequest
from tenancy.models import Agreement, Payment


class ToolError(Exception):
    """Shown to the model as an error result (is_error=True); it can then explain or try something else."""


def _building(user, code):
    if not code:
        return None
    b = scoped_buildings(user).filter(code__iexact=code.strip()).first()
    if b is None:
        codes = ", ".join(scoped_buildings(user).values_list("code", flat=True)) or "none"
        raise ToolError(f"No building with code {code!r} is available to you. Buildings you can access: {codes}.")
    return b


def _limit(value, default=20, cap=50):
    try:
        return max(1, min(int(value or default), cap))
    except (TypeError, ValueError):
        return default


# ------------------------------------------------------------------- the tools
def portfolio_overview(user):
    stats = building_stats(scoped_buildings(user), today())
    return {
        "as_of": today(),
        "totals": portfolio_kpis(stats),
        "buildings": [{k: s[k] for k in ("code", "name", "area", "manager_name", "total_rooms", "occupied_rooms",
                                         "vacant_rooms", "occupancy_rate", "collected_this_month", "outstanding",
                                         "collection_rate", "expenses_this_month", "open_maintenance",
                                         "health_score")} for s in stats],
    }


def building_details(user, building_code):
    b = _building(user, building_code)
    if b is None:
        raise ToolError("building_code is required.")
    stats = building_stats(scoped_buildings(user).filter(pk=b.pk), today())[0]
    stats.pop("id", None)
    stats.pop("manager", None)
    return stats


def overdue_tenants(user, building_code=None, min_days_overdue=0, min_balance=0, limit=20):
    t = today()
    qs = annotate_balance(scope_queryset(Agreement.objects.select_related("tenant", "room__building"), user,
                                         "room__building"), t).filter(balance__gt=0)
    if b := _building(user, building_code):
        qs = qs.filter(room__building=b)
    if min_balance:
        qs = qs.filter(balance__gte=Decimal(str(min_balance)))
    qs = qs.annotate(last_payment_on=Subquery(Payment.objects.filter(agreement=OuterRef("pk")).values("agreement")
                                              .annotate(m=Max("paid_on")).values("m")[:1])).order_by("-balance")
    rows = list(qs)
    oldest = oldest_unpaid_due_dates([a.pk for a in rows], {a.pk: a.paid_to_date for a in rows}, t)
    result = []
    for a in rows:
        due = oldest.get(a.pk)
        days = (t - due).days if due else 0
        if days >= int(min_days_overdue or 0):
            result.append({"tenant": a.tenant.full_name, "phone": a.tenant.phone, "building": a.room.building.code,
                           "room": a.room.number, "balance": a.balance, "rent_per_period": a.rent_amount, "rent_frequency": a.frequency,
                           "days_overdue": days, "oldest_unpaid_due": due, "last_payment_on": a.last_payment_on})
    n = _limit(limit)
    return {"matching_tenants": len(result), "total_owed": sum((r["balance"] for r in result), Decimal(0)),
            "showing": min(n, len(result)), "tenants": result[:n]}


def expiring_leases(user, within_days=30, building_code=None, limit=20):
    t = today()
    days = max(1, min(int(within_days or 30), 365))
    qs = scope_queryset(Agreement.objects.filter(status=Agreement.Status.ACTIVE, end_date__gte=t,
                                                 end_date__lte=t + timedelta(days=days)), user, "room__building")
    if b := _building(user, building_code):
        qs = qs.filter(room__building=b)
    qs = qs.select_related("tenant", "room__building").order_by("end_date")
    n = _limit(limit)
    rows = [{"tenant": a.tenant.full_name, "building": a.room.building.code, "room": a.room.number,
             "end_date": a.end_date, "days_left": (a.end_date - t).days, "rent_per_period": a.rent_amount, "rent_frequency": a.frequency}
            for a in qs[:n]]
    total = qs.count()
    return {"within_days": days, "matching_leases": total, "showing": len(rows), "leases": rows}


def find_tenant(user, query):
    q = (query or "").strip()
    if len(q) < 2:
        raise ToolError("Give at least 2 characters of a name, phone number or room number.")
    t = today()
    qs = annotate_balance(scope_queryset(Agreement.objects.select_related("tenant", "room__building"), user,
                                         "room__building"), t)
    qs = qs.filter(Q(tenant__full_name__icontains=q) | Q(tenant__phone__icontains=q) | Q(room__number=q))
    rows = []
    for a in qs.order_by("-start_date")[:10]:
        last = Payment.objects.filter(agreement=a).order_by("-paid_on").values_list("paid_on", "amount").first()
        rows.append({"tenant": a.tenant.full_name, "phone": a.tenant.phone, "building": a.room.building.code,
                     "room": a.room.number, "agreement_status": a.status, "start_date": a.start_date,
                     "end_date": a.end_date, "rent_per_period": a.rent_amount, "rent_frequency": a.frequency,
                     "balance": a.balance, "last_payment": {"date": last[0], "amount": last[1]} if last else None})
    return {"matches": len(rows), "results": rows}


def maintenance_requests(user, status="open", priority=None, building_code=None, limit=20):
    qs = scope_queryset(MaintenanceRequest.objects.select_related("room__building"), user, "room__building")
    status = (status or "open").lower()
    if status == "open":
        qs = qs.exclude(status="DONE")
    elif status in ("in_progress", "done"):
        qs = qs.filter(status=status.upper())
    if priority:
        qs = qs.filter(priority=priority.upper())
    if b := _building(user, building_code):
        qs = qs.filter(room__building=b)
    t = today()
    n = _limit(limit)
    rows = [{"building": m.room.building.code, "room": m.room.number, "priority": m.priority, "status": m.status,
             "description": m.description[:200], "assignee": m.assignee or None,
             "days_open": (t - m.created_at.date()).days, "estimated_cost": m.estimated_cost}
            for m in qs.order_by("-priority", "created_at")[:n]]
    return {"matching_requests": qs.count(), "showing": len(rows), "requests": rows}


def finance_summary(user, month=None, building_code=None):
    data = finance(user, parse_month(month), today())
    data.pop("trend", None)
    if b := _building(user, building_code):
        data["buildings"] = [r for r in data["buildings"] if r["building_id"] == b.pk]
        data.pop("expense_categories", None)  # categories are portfolio-wide
        data["totals"] = data["buildings"][0] if data["buildings"] else {}
    for r in data["buildings"]:
        r.pop("building_id", None)
    return data


def collection_trend(user, months=6):
    return {"scope": "all buildings you can access",
            "months": monthly_trend(user, months=max(2, min(int(months or 6), 12)), today=today())}


def manager_performance(user):
    if not user.is_owner:
        raise ToolError("Only the owner can compare managers.")
    t = today()
    rows = managers_performance(building_stats(scoped_buildings(user), t), t)
    for r in rows:
        r.pop("manager", None)
    return {"note": "Figures are for the buildings each manager runs now; credited_this_month credits each "
                    "payment to whoever managed the building on the payment date.", "managers": rows}


# ------------------------------------------------------------ schemas for Claude
_code = {"type": "string", "description": "Building code such as WR-04. Omit for all buildings you can access."}
_limit_schema = {"type": "integer", "minimum": 1, "maximum": 50, "description": "Maximum rows to return (default 20)."}

TOOLS = [
    {"name": "portfolio_overview",
     "description": "Totals and per-building figures for every building the user can access: rooms, occupancy, "
                    "rent collected this month, outstanding rent, collection rate, expenses, open maintenance, "
                    "health score (0-100). Start here for broad questions.",
     "input_schema": {"type": "object", "properties": {}, "additionalProperties": False}},
    {"name": "building_details",
     "description": "All current figures for one building.",
     "input_schema": {"type": "object", "properties": {"building_code": {**_code, "description": "Building code, e.g. WR-04."}},
                      "required": ["building_code"], "additionalProperties": False}},
    {"name": "overdue_tenants",
     "description": "Tenants who owe rent, largest balance first, with days overdue (oldest unpaid charge) and "
                    "last payment date. Includes the total owed by everyone matching.",
     "input_schema": {"type": "object", "properties": {
         "building_code": _code,
         "min_days_overdue": {"type": "integer", "minimum": 0, "description": "Only tenants overdue at least this many days (e.g. 60 for two months)."},
         "min_balance": {"type": "number", "minimum": 0, "description": "Only balances of at least this many AED."},
         "limit": _limit_schema}, "additionalProperties": False}},
    {"name": "expiring_leases",
     "description": "Active agreements ending within the next N days, soonest first.",
     "input_schema": {"type": "object", "properties": {
         "within_days": {"type": "integer", "minimum": 1, "maximum": 365, "description": "Window in days (default 30)."},
         "building_code": _code, "limit": _limit_schema}, "additionalProperties": False}},
    {"name": "find_tenant",
     "description": "Look up tenants by part of a name, a phone number or an exact room number. Returns their "
                    "agreements, rent, balance and last payment.",
     "input_schema": {"type": "object", "properties": {"query": {"type": "string", "description": "Name, phone or room number."}},
                      "required": ["query"], "additionalProperties": False}},
    {"name": "maintenance_requests",
     "description": "Maintenance requests, urgent first then oldest.",
     "input_schema": {"type": "object", "properties": {
         "status": {"type": "string", "enum": ["open", "in_progress", "done", "any"], "description": "'open' (default) means not done yet."},
         "priority": {"type": "string", "enum": ["URGENT", "HIGH", "MEDIUM", "LOW"]},
         "building_code": _code, "limit": _limit_schema}, "additionalProperties": False}},
    {"name": "finance_summary",
     "description": "Rent due, collected, expenses and profit per building for one month, plus the expense mix by category.",
     "input_schema": {"type": "object", "properties": {
         "month": {"type": "string", "pattern": "^\\d{4}-\\d{2}$", "description": "YYYY-MM; omit for the current month."},
         "building_code": _code}, "additionalProperties": False}},
    {"name": "collection_trend",
     "description": "Month-by-month rent due, collected, expenses and profit across all accessible buildings.",
     "input_schema": {"type": "object", "properties": {
         "months": {"type": "integer", "minimum": 2, "maximum": 12, "description": "How many months back (default 6)."}},
         "additionalProperties": False}},
    {"name": "manager_performance",
     "description": "Owner only: compare managers by occupancy, collection, outstanding rent and health of the buildings they run.",
     "input_schema": {"type": "object", "properties": {}, "additionalProperties": False}},
]

HANDLERS = {
    "portfolio_overview": portfolio_overview,
    "building_details": building_details,
    "overdue_tenants": overdue_tenants,
    "expiring_leases": expiring_leases,
    "find_tenant": find_tenant,
    "maintenance_requests": maintenance_requests,
    "finance_summary": finance_summary,
    "collection_trend": collection_trend,
    "manager_performance": manager_performance,
}


def _json_default(o):
    if isinstance(o, Decimal):
        return float(o)
    if isinstance(o, date):
        return o.isoformat()
    return str(o)


def run_tool(user, name, args) -> tuple[str, bool]:
    """Returns (JSON text, is_error). Unknown tools and bad arguments come back as errors, never exceptions."""
    handler = HANDLERS.get(name)
    if handler is None:
        return json.dumps({"error": f"Unknown tool {name}."}), True
    try:
        return json.dumps(handler(user, **(args or {})), default=_json_default), False
    except ToolError as exc:
        return json.dumps({"error": str(exc)}), True
    except TypeError as exc:  # unexpected argument names
        return json.dumps({"error": f"Invalid arguments: {exc}"}), True
