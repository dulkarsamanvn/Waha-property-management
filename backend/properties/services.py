"""Owner actions on the portfolio: adding a building with its rooms."""

from django.db import transaction
from rest_framework.exceptions import ValidationError

from audit.services import log_action

from .models import Building, Room


@transaction.atomic
def create_building(*, user, code, name, area, manager, floors, layout) -> Building:
    """
    Creates the building and every room in one transaction (all or nothing).
    layout: {room_type: (rooms_per_floor, monthly_rent)}. Rooms are numbered FFUU, e.g. 0412 = floor 4, unit 12,
    the same scheme as the demo data. New rooms start AVAILABLE.
    """
    building = Building.objects.create(code=code, name=name, area=area, floors=floors, manager=manager)
    rooms = []
    for floor in range(1, floors + 1):
        unit = 0
        for room_type in (Room.RoomType.STUDIO, Room.RoomType.ONE_BR, Room.RoomType.TWO_BR):
            count, rent = layout.get(room_type, (0, None))
            for _ in range(count):
                unit += 1
                rooms.append(Room(building=building, number=f"{floor:02d}{unit:02d}", floor=floor,
                                  room_type=room_type, monthly_rent=rent, status=Room.Status.AVAILABLE))
    Room.objects.bulk_create(rooms, batch_size=1000)
    log_action(user, "BUILDING_CREATED", "Building", building.pk, building=building,
               code=code, name=name, rooms=len(rooms),
               to_manager=manager.get_full_name() if manager else None)
    return building


@transaction.atomic
def update_building(*, user, building, **fields) -> Building:
    changes = {k: v for k, v in fields.items() if getattr(building, k) != v}
    for k, v in changes.items():
        setattr(building, k, v)
    if changes:
        building.save(update_fields=list(changes))
        log_action(user, "BUILDING_UPDATED", "Building", building.pk, building=building, code=building.code,
                   name=building.name, changed=sorted(changes))
    return building


@transaction.atomic
def deactivate_building(*, user, building_id) -> Building:
    """
    Only an empty building can be deactivated: with tenants or open work orders its rent and costs would
    silently drop out of the figures. The building is also unassigned, so its manager loses access.
    """
    from operations.models import MaintenanceRequest  # local import: operations depends on properties
    from tenancy.models import Agreement

    building = Building.objects.select_for_update().get(pk=building_id)
    if not building.is_active:
        raise ValidationError({"detail": "This building is already deactivated."})
    active = Agreement.objects.filter(room__building=building, status=Agreement.Status.ACTIVE).count()
    if active:
        raise ValidationError({"detail": f"{building.code} has {active} active agreement{'s' if active != 1 else ''}. "
                                         "Check the tenants out before deactivating it."})
    open_jobs = MaintenanceRequest.objects.filter(room__building=building).exclude(status="DONE").count()
    if open_jobs:
        raise ValidationError({"detail": f"{building.code} has {open_jobs} open maintenance request"
                                         f"{'s' if open_jobs != 1 else ''}. Complete them first."})
    old_manager = building.manager
    building.is_active = False
    building.manager = None
    building.save(update_fields=["is_active", "manager"])
    log_action(user, "BUILDING_DEACTIVATED", "Building", building.pk, building=building, code=building.code,
               name=building.name, from_manager=old_manager.get_full_name() if old_manager else None)
    return building


@transaction.atomic
def activate_building(*, user, building_id) -> Building:
    building = Building.objects.select_for_update().get(pk=building_id)
    if building.is_active:
        raise ValidationError({"detail": "This building is already active."})
    building.is_active = True
    building.save(update_fields=["is_active"])
    log_action(user, "BUILDING_ACTIVATED", "Building", building.pk, building=building, code=building.code, name=building.name)
    return building
