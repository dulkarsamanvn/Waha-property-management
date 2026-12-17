"""
Building-level access control. Every API query goes through these helpers, so a
manager can never read or write another manager's building, whatever the UI shows.
"""

from rest_framework.exceptions import PermissionDenied

from properties.models import Building

ACCESS_DENIED_MESSAGE = "You do not have access to this building."
DEACTIVATED_MESSAGE = "This building is deactivated."


def accessible_building_ids(user):
    """None means "all buildings" (owner). Otherwise the ids of the user's assigned buildings.
    Cached on the user object, which lives for one request."""
    if user.is_owner:
        return None
    if not hasattr(user, "_building_ids_cache"):
        user._building_ids_cache = set(Building.objects.filter(manager=user).values_list("id", flat=True))
    return user._building_ids_cache


def can_access_building(user, building_id) -> bool:
    ids = accessible_building_ids(user)
    return ids is None or int(building_id) in ids


def inactive_building_ids(user):
    """Ids of deactivated buildings, cached for the request like the access list."""
    if not hasattr(user, "_inactive_ids_cache"):
        user._inactive_ids_cache = set(Building.objects.filter(is_active=False).values_list("id", flat=True))
    return user._inactive_ids_cache


def assert_building_access(user, building_id):
    """Raise 403 unless the user may see/change this building. Call before every write.
    Deactivated buildings are refused for everyone, the owner included."""
    if not can_access_building(user, building_id):
        raise PermissionDenied(ACCESS_DENIED_MESSAGE)
    if int(building_id) in inactive_building_ids(user):
        raise PermissionDenied(DEACTIVATED_MESSAGE)


def scope_queryset(qs, user, building_lookup="building"):
    """Filter any queryset down to the user's buildings.
    building_lookup is the ORM path from the model to Building,
    e.g. 'building' (Room, Expense), 'room__building' (Agreement), 'id' (Building)."""
    ids = accessible_building_ids(user)
    if ids is None:
        return qs
    return qs.filter(**{f"{building_lookup}__in": ids})
