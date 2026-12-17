from django.shortcuts import get_object_or_404

from .access import assert_building_access, scope_queryset


class BuildingScopedMixin:
    """
    Add to any ViewSet whose model belongs to a building.

    * list:   only rows in the user's buildings are returned
    * detail: a row in another manager's building returns 403 (not 404),
              so the block is explicit and easy to demonstrate

    Set building_lookup to the ORM path from the model to Building:
    'building' for Room/Expense, 'room__building' for Agreement/MaintenanceRequest,
    'agreement__room__building' for Payment, 'id' for Building itself.
    Override base_queryset() when the queryset needs per-request annotations.
    """

    building_lookup = "building"

    def base_queryset(self):
        """The full, unscoped queryset (defaults to the class `queryset`)."""
        return super().get_queryset()

    def get_queryset(self):
        qs = scope_queryset(self.base_queryset(), self.request.user, self.building_lookup)
        if getattr(self, "action", None) == "list":
            # deactivated buildings drop out of every list; a detail lookup still reaches
            # assert_building_access, which answers 403 "This building is deactivated."
            active = "is_active" if self.building_lookup == "id" else f"{self.building_lookup}__is_active"
            qs = qs.filter(**{active: True})
        return qs

    def get_object(self):
        # Look the object up WITHOUT the scope, then check access explicitly → 403 instead of 404.
        lookup_url_kwarg = self.lookup_url_kwarg or self.lookup_field
        obj = get_object_or_404(self.base_queryset(), **{self.lookup_field: self.kwargs[lookup_url_kwarg]})
        assert_building_access(self.request.user, self.building_id_of(obj))
        self.check_object_permissions(self.request, obj)
        return obj

    def building_id_of(self, obj):
        """Follow building_lookup on the instance: 'room__building' → obj.room.building_id."""
        if self.building_lookup in ("id", "pk"):
            return obj.pk
        *path, last = self.building_lookup.split("__")
        for attr in path:
            obj = getattr(obj, attr)
        return getattr(obj, f"{last}_id")
