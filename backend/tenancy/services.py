"""
Tenancy workflows. Each function is one database transaction: either every row is
written (tenant, agreement, charges, payment, room status, audit log) or none is.
The room row is locked with SELECT ... FOR UPDATE so two managers can't book it at once;
the one_active_agreement_per_room constraint is the final safety net.
"""

from datetime import date, timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Sum
from rest_framework.exceptions import ValidationError

from audit.services import log_action
from core.access import assert_building_access
from core.dates import today
from operations.models import MaintenanceRequest
from properties.models import Room

from .billing import MONTHS_PER_PERIOD, charge_schedule
from .models import Agreement, Payment, RentCharge, Tenant

BOOKABLE_STATUSES = (Room.Status.AVAILABLE, Room.Status.RESERVED)


def _create_charges(agreement: Agreement):
    RentCharge.objects.bulk_create(
        RentCharge(agreement=agreement, due_date=d, amount=a)
        for d, a in charge_schedule(agreement.start_date, agreement.end_date, agreement.frequency,
                                    agreement.rent_amount)
    )


def _validate_term(start: date, end: date):
    if end <= start:
        raise ValidationError({"end_date": "End date must be after the start date."})
    if (end - start).days > 366 * 5:
        raise ValidationError({"end_date": "Agreements longer than 5 years are not supported."})


def _record_payment(agreement, amount, paid_on, method, reference, user):
    payment = Payment.objects.create(agreement=agreement, amount=amount, paid_on=paid_on, method=method,
                                     reference=reference or "", recorded_by=user)
    log_action(user, "PAYMENT_RECORDED", "Payment", payment.pk, building=agreement.room.building,
               agreement=agreement.pk, amount=str(amount), method=method)
    return payment


@transaction.atomic
def onboard_tenant(*, user, room_id, tenant: dict, agreement: dict, payment: dict | None) -> Agreement:
    """Scenario 2: tenant → agreement → rent schedule → first payment → room OCCUPIED."""
    room = Room.objects.select_for_update().select_related("building").filter(pk=room_id).first()
    if room is None:
        raise ValidationError({"room": "Room not found."})
    assert_building_access(user, room.building_id)

    if room.status not in BOOKABLE_STATUSES:
        raise ValidationError({"room": f"Room {room.number} is {room.get_status_display().lower()}, "
                                       f"not available for a new tenant."})
    if Agreement.objects.filter(room=room, status=Agreement.Status.ACTIVE).exists():
        raise ValidationError({"room": f"Room {room.number} already has an active agreement."})

    start, end = agreement["start_date"], agreement["end_date"]
    _validate_term(start, end)
    frequency = agreement["frequency"]
    rent = agreement.get("rent_amount") or room.monthly_rent * MONTHS_PER_PERIOD[frequency]

    tenant_obj = Tenant.objects.create(**tenant)
    try:
        with transaction.atomic():  # savepoint, so the constraint error can be reported cleanly
            ag = Agreement.objects.create(
                tenant=tenant_obj, room=room, start_date=start, end_date=end, frequency=frequency,
                rent_amount=rent, deposit=agreement.get("deposit") or Decimal("0"),
            )
    except IntegrityError:
        raise ValidationError({"room": f"Room {room.number} was just booked by someone else."})
    _create_charges(ag)

    room.status = Room.Status.OCCUPIED
    room.save(update_fields=["status"])

    log_action(user, "TENANT_ONBOARDED", "Agreement", ag.pk, building=room.building,
               tenant=tenant_obj.full_name, room=room.number, rent=str(rent), frequency=frequency)
    if payment and payment.get("amount"):
        _check_payment_amount(ag, payment["amount"])
        _record_payment(ag, payment["amount"], payment.get("paid_on") or today(), payment["method"],
                        payment.get("reference"), user)
    return ag


@transaction.atomic
def renew_agreement(*, user, agreement_id, end_date, rent_amount=None, frequency=None, deposit=None) -> Agreement:
    """Ends the current agreement and starts a new one the next day, linked by renewed_from."""
    old = Agreement.objects.select_for_update().select_related("room__building", "tenant").get(pk=agreement_id)
    assert_building_access(user, old.room.building_id)
    if old.status != Agreement.Status.ACTIVE:
        raise ValidationError({"detail": "Only an active agreement can be renewed."})

    start = old.end_date + timedelta(days=1)
    _validate_term(start, end_date)
    frequency = frequency or old.frequency
    rent = rent_amount or (old.rent_amount / MONTHS_PER_PERIOD[old.frequency] * MONTHS_PER_PERIOD[frequency])

    old.status = Agreement.Status.ENDED  # end first: only one ACTIVE agreement per room is allowed
    old.save(update_fields=["status"])
    new = Agreement.objects.create(
        tenant=old.tenant, room=old.room, start_date=start, end_date=end_date, frequency=frequency,
        rent_amount=Decimal(rent).quantize(Decimal("0.01")),
        deposit=old.deposit if deposit is None else deposit, renewed_from=old,
    )
    _create_charges(new)
    log_action(user, "AGREEMENT_RENEWED", "Agreement", new.pk, building=old.room.building,
               previous=old.pk, tenant=old.tenant.full_name, end_date=str(end_date), rent=str(new.rent_amount))
    return new


@transaction.atomic
def checkout_agreement(*, user, agreement_id, checkout_date: date) -> dict:
    """Tenant moves out: agreement ENDED, future charges removed, room AVAILABLE again."""
    ag = Agreement.objects.select_for_update().select_related("room__building", "tenant").get(pk=agreement_id)
    assert_building_access(user, ag.room.building_id)
    if ag.status != Agreement.Status.ACTIVE:
        raise ValidationError({"detail": "This agreement has already ended."})
    if checkout_date <= ag.start_date:
        raise ValidationError({"checkout_date": "Checkout must be after the agreement start date."})

    removed = RentCharge.objects.filter(agreement=ag, due_date__gt=checkout_date).delete()[0]
    ag.status = Agreement.Status.ENDED
    ag.end_date = min(ag.end_date, checkout_date)
    ag.save(update_fields=["status", "end_date"])

    room = Room.objects.select_for_update().get(pk=ag.room_id)
    if room.status == Room.Status.MAINTENANCE:
        # room is blocked by maintenance: it becomes AVAILABLE when that work is completed
        MaintenanceRequest.objects.filter(room=room, blocks_room=True).exclude(status="DONE").update(
            previous_room_status=Room.Status.AVAILABLE)
    else:
        room.status = Room.Status.AVAILABLE
        room.save(update_fields=["status"])

    charged = ag.charges.filter(due_date__lte=today()).aggregate(t=Sum("amount"))["t"] or Decimal(0)
    paid = ag.payments.aggregate(t=Sum("amount"))["t"] or Decimal(0)
    balance = charged - paid
    summary = {
        "agreement": ag.pk,
        "future_charges_removed": removed,
        "balance": balance,
        "deposit": ag.deposit,
        "deposit_refund": max(ag.deposit - max(balance, 0), Decimal(0)),
    }
    log_action(user, "TENANT_CHECKED_OUT", "Agreement", ag.pk, building=ag.room.building,
               tenant=ag.tenant.full_name, room=ag.room.number, balance=str(balance))
    return summary


def _check_payment_amount(agreement, amount):
    """A payment can't exceed what is still owed for the whole agreement term (advance payments allowed)."""
    total = agreement.charges.aggregate(t=Sum("amount"))["t"] or Decimal(0)
    paid = agreement.payments.aggregate(t=Sum("amount"))["t"] or Decimal(0)
    if amount > total - paid:
        raise ValidationError({"amount": f"Amount exceeds the remaining rent for this agreement "
                                         f"(AED {total - paid:,.2f})."})


@transaction.atomic
def record_payment(*, user, agreement_id, amount, paid_on, method, reference="") -> Payment:
    """Scenario 3: a payment lowers the balance; dashboards recalculate from the records."""
    ag = Agreement.objects.select_for_update().select_related("room__building").get(pk=agreement_id)
    assert_building_access(user, ag.room.building_id)
    if paid_on > today():
        raise ValidationError({"paid_on": "Payment date can't be in the future."})
    _check_payment_amount(ag, amount)
    return _record_payment(ag, amount, paid_on, method, reference, user)
