"""
Maintenance workflow (Scenario 4):
  create with blocks_room → room becomes MAINTENANCE (previous status remembered)
  complete with actual cost → room returns to its previous status + Maintenance expense recorded
"""

from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from audit.services import log_action
from core.access import assert_building_access
from core.dates import today
from properties.models import Room

from .models import Expense, MaintenanceRequest, ReviewRequest


@transaction.atomic
def create_maintenance(*, user, room_id, description, priority, assignee="", estimated_cost=None,
                       blocks_room=False) -> MaintenanceRequest:
    room = Room.objects.select_for_update().select_related("building").filter(pk=room_id).first()
    if room is None:
        raise ValidationError({"room": "Room not found."})
    assert_building_access(user, room.building_id)

    previous = ""
    if blocks_room:
        if room.status == Room.Status.MAINTENANCE:
            raise ValidationError({"blocks_room": f"Room {room.number} is already under maintenance."})
        previous = room.status
        room.status = Room.Status.MAINTENANCE
        room.save(update_fields=["status"])

    req = MaintenanceRequest.objects.create(
        room=room, description=description, priority=priority, assignee=assignee,
        estimated_cost=estimated_cost, blocks_room=blocks_room, previous_room_status=previous, created_by=user,
    )
    log_action(user, "MAINTENANCE_CREATED", "MaintenanceRequest", req.pk, building=room.building,
               room=room.number, priority=priority, blocks_room=blocks_room)
    return req


@transaction.atomic
def start_maintenance(*, user, request_id, assignee=None) -> MaintenanceRequest:
    req = MaintenanceRequest.objects.select_for_update().select_related("room__building").get(pk=request_id)
    assert_building_access(user, req.room.building_id)
    if req.status != MaintenanceRequest.Status.OPEN:
        raise ValidationError({"detail": "Only an open request can be started."})
    req.status = MaintenanceRequest.Status.IN_PROGRESS
    if assignee:
        req.assignee = assignee
    req.save(update_fields=["status", "assignee"])
    log_action(user, "MAINTENANCE_STARTED", "MaintenanceRequest", req.pk, building=req.room.building)
    return req


@transaction.atomic
def complete_maintenance(*, user, request_id, actual_cost: Decimal) -> MaintenanceRequest:
    req = MaintenanceRequest.objects.select_for_update().select_related("room__building").get(pk=request_id)
    room = Room.objects.select_for_update().get(pk=req.room_id)
    assert_building_access(user, room.building_id)
    if req.status == MaintenanceRequest.Status.DONE:
        raise ValidationError({"detail": "This request is already completed."})

    req.status = MaintenanceRequest.Status.DONE
    req.actual_cost = actual_cost
    req.completed_at = timezone.now()
    req.save(update_fields=["status", "actual_cost", "completed_at"])

    if req.blocks_room and room.status == Room.Status.MAINTENANCE:
        room.status = req.previous_room_status or Room.Status.AVAILABLE
        room.save(update_fields=["status"])

    if actual_cost and actual_cost > 0:
        Expense.objects.create(
            building=req.room.building, category=Expense.Category.MAINTENANCE, amount=actual_cost,
            date=today(), description=f"{req.description} (room {room.number})", maintenance_request=req,
            recorded_by=user,
        )
    log_action(user, "MAINTENANCE_COMPLETED", "MaintenanceRequest", req.pk, building=req.room.building,
               room=room.number, actual_cost=str(actual_cost), room_status=room.status)
    return req


@transaction.atomic
def record_expense(*, user, building, category, amount, date, description) -> Expense:
    assert_building_access(user, building.pk)
    if date > today():
        raise ValidationError({"date": "Expense date can't be in the future."})
    exp = Expense.objects.create(building=building, category=category, amount=amount, date=date,
                                 description=description, recorded_by=user)
    log_action(user, "EXPENSE_RECORDED", "Expense", exp.pk, building=building, category=category,
               amount=str(amount))
    return exp


@transaction.atomic
def submit_review(*, user, building, kind, title, message, amount=None) -> ReviewRequest:
    assert_building_access(user, building.pk)
    rr = ReviewRequest.objects.create(building=building, kind=kind, title=title, message=message, amount=amount,
                                      submitted_by=user)
    log_action(user, "REVIEW_SUBMITTED", "ReviewRequest", rr.pk, building=building, title=title)
    return rr


@transaction.atomic
def respond_review(*, user, review_id, status, comment="") -> ReviewRequest:
    rr = ReviewRequest.objects.select_for_update().select_related("building").get(pk=review_id)
    if rr.status != ReviewRequest.Status.PENDING:
        raise ValidationError({"detail": "This request has already been reviewed."})
    if status == ReviewRequest.Status.PENDING:
        raise ValidationError({"status": "Choose approve, reject or acknowledge."})
    rr.status = status
    rr.owner_comment = comment
    rr.reviewed_by = user
    rr.reviewed_at = timezone.now()
    rr.save(update_fields=["status", "owner_comment", "reviewed_by", "reviewed_at"])
    log_action(user, "REVIEW_RESPONDED", "ReviewRequest", rr.pk, building=rr.building, status=status)
    return rr
