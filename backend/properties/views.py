import django_filters
from django.db.models import Count, Exists, OuterRef, Q, Subquery
from rest_framework import viewsets
from rest_framework.response import Response

from core.dates import today
from core.metrics import annotate_balance, building_stats
from core.mixins import BuildingScopedMixin
from core.pagination import StandardPagination
from operations.models import MaintenanceRequest
from tenancy.models import Agreement
from tenancy.serializers import AgreementSerializer, PaymentSerializer, RentChargeSerializer, TenantSerializer

from .models import Building, Room
from .serializers import RoomListSerializer


class BuildingViewSet(BuildingScopedMixin, viewsets.ReadOnlyModelViewSet):
    """
    GET /api/buildings/        buildings the user can access, with live stats (owner: all 9)
    GET /api/buildings/{id}/   one building + per-floor room counts; 403 for another manager's building
    """

    building_lookup = "id"
    pagination_class = None
    queryset = Building.objects.order_by("code")

    def list(self, request, *args, **kwargs):
        return Response(building_stats(self.get_queryset(), today()))

    def retrieve(self, request, *args, **kwargs):
        building = self.get_object()  # 403 if not allowed
        data = building_stats(Building.objects.filter(pk=building.pk), today())[0]
        data["floor_summary"] = list(
            Room.objects.filter(building=building).values("floor").annotate(
                total=Count("id"),
                available=Count("id", filter=Q(status=Room.Status.AVAILABLE)),
                occupied=Count("id", filter=Q(status=Room.Status.OCCUPIED)),
                reserved=Count("id", filter=Q(status=Room.Status.RESERVED)),
                maintenance=Count("id", filter=Q(status=Room.Status.MAINTENANCE)),
            ).order_by("floor")
        )
        return Response(data)


class RoomFilter(django_filters.FilterSet):
    search = django_filters.CharFilter(method="filter_search", label="Room number or tenant name")

    class Meta:
        model = Room
        fields = ["building", "floor", "status", "room_type"]

    def filter_search(self, qs, name, value):
        value = value.strip()
        if not value:
            return qs
        tenant_match = Agreement.objects.filter(room=OuterRef("pk"), status=Agreement.Status.ACTIVE,
                                                tenant__full_name__icontains=value)
        return qs.filter(Q(number__icontains=value) | Exists(tenant_match))


_ACTIVE = Agreement.objects.filter(room=OuterRef("pk"), status=Agreement.Status.ACTIVE)


class RoomViewSet(BuildingScopedMixin, viewsets.ReadOnlyModelViewSet):
    """
    GET /api/rooms/?building=&floor=&status=&room_type=&search=&page=   room grid, 100 per page
    GET /api/rooms/{id}/   room panel: current tenant, agreement, balance, payments, maintenance
    """

    building_lookup = "building"
    serializer_class = RoomListSerializer
    pagination_class = StandardPagination
    filterset_class = RoomFilter
    ordering_fields = ["number", "floor", "monthly_rent"]
    ordering = ["number"]
    queryset = Room.objects.select_related("building").annotate(
        tenant_name=Subquery(_ACTIVE.values("tenant__full_name")[:1]),
        agreement_id=Subquery(_ACTIVE.values("id")[:1]),
        agreement_end=Subquery(_ACTIVE.values("end_date")[:1]),
    )

    def retrieve(self, request, *args, **kwargs):
        room = self.get_object()
        data = RoomListSerializer(room).data
        data["building_name"] = room.building.name

        ag = (annotate_balance(Agreement.objects.filter(room=room, status=Agreement.Status.ACTIVE), today())
              .select_related("tenant", "room__building").first())
        data["agreement"] = AgreementSerializer(ag).data if ag else None
        data["tenant"] = TenantSerializer(ag.tenant).data if ag else None
        if ag:
            data["charges"] = RentChargeSerializer(ag.charges.order_by("due_date"), many=True).data
            data["payments"] = PaymentSerializer(
                ag.payments.select_related("recorded_by", "agreement__tenant", "agreement__room__building")
                .order_by("-paid_on")[:12], many=True).data
        data["maintenance"] = list(
            MaintenanceRequest.objects.filter(room=room).order_by("-created_at")
            .values("id", "description", "priority", "status", "blocks_room", "assignee", "estimated_cost",
                    "actual_cost", "created_at", "completed_at")[:10]
        )
        data["history"] = AgreementSerializer(
            Agreement.objects.filter(room=room).exclude(status=Agreement.Status.ACTIVE)
            .select_related("tenant", "room__building").order_by("-start_date")[:5], many=True).data
        return Response(data)
