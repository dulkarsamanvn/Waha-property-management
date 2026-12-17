from django.db.models import Q
from rest_framework import serializers, viewsets
from rest_framework.response import Response
from rest_framework.views import APIView

from audit.models import AuditLog

from . import reports
from .access import accessible_building_ids
from .dates import parse_month, today
from .pagination import StandardPagination


class DashboardView(APIView):
    """GET /api/dashboard/   KPIs, building comparison, trend, alerts, manager performance (owner), activity.
    Owner sees the whole portfolio; a manager sees the same page for their own buildings."""

    def get(self, request):
        return Response(reports.dashboard(request.user, today()))


class AlertsView(APIView):
    """GET /api/reports/alerts/   overdue, expiring 30/60/90, vacant, maintenance, underperforming, large expenses"""

    def get(self, request):
        return Response(reports.alerts(request.user, today()))


class FinanceView(APIView):
    """GET /api/reports/finance/?month=YYYY-MM   revenue vs expenses trend + per-building P&L"""

    def get(self, request):
        return Response(reports.finance(request.user, parse_month(request.query_params.get("month")), today()))


class AuditLogSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source="user.get_full_name", read_only=True, default=None)
    building_code = serializers.CharField(source="building.code", read_only=True, default=None)

    class Meta:
        model = AuditLog
        fields = ["id", "action", "entity", "entity_id", "user_name", "building", "building_code", "details",
                  "created_at"]


class ActivityViewSet(viewsets.ReadOnlyModelViewSet):
    """GET /api/activity/?action=&building=   activity log (owner: everything; manager: own buildings)."""

    serializer_class = AuditLogSerializer
    pagination_class = StandardPagination
    filterset_fields = ["action", "building", "entity"]

    def get_queryset(self):
        qs = AuditLog.objects.select_related("user", "building").order_by("-created_at")
        ids = accessible_building_ids(self.request.user)
        if ids is not None:
            qs = qs.filter(Q(building_id__in=ids) | Q(user=self.request.user))
        return qs
