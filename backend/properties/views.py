from rest_framework import viewsets

from core.mixins import BuildingScopedMixin

from .models import Building
from .serializers import BuildingSerializer


class BuildingViewSet(BuildingScopedMixin, viewsets.ReadOnlyModelViewSet):
    """
    GET /api/buildings/        buildings the user can access (owner: all 9)
    GET /api/buildings/{id}/   403 if the building belongs to another manager
    Stats (occupancy, income, outstanding...) are added in the next block.
    """

    building_lookup = "id"
    serializer_class = BuildingSerializer
    pagination_class = None
    queryset = Building.objects.select_related("manager").order_by("code")
