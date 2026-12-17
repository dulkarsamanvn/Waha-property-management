import django_filters
from django.db.models import Sum
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from core.dates import month_range, parse_month
from core.mixins import BuildingScopedMixin
from core.pagination import StandardPagination
from core.permissions import IsOwner

from . import services
from .models import Expense, MaintenanceRequest, ReviewRequest
from .serializers import (
    CompleteMaintenanceSerializer,
    ExpenseSerializer,
    MaintenanceSerializer,
    MaintenanceUpdateSerializer,
    RespondReviewSerializer,
    ReviewRequestSerializer,
    StartMaintenanceSerializer,
)


# -------------------------------------------------------------------- maintenance
class MaintenanceFilter(django_filters.FilterSet):
    building = django_filters.NumberFilter(field_name="room__building")
    open = django_filters.BooleanFilter(method="filter_open", label="Only open / in progress")

    class Meta:
        model = MaintenanceRequest
        fields = ["status", "priority", "building", "room", "blocks_room"]

    def filter_open(self, qs, name, value):
        return qs.exclude(status="DONE") if value else qs


class MaintenanceViewSet(BuildingScopedMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin,
                         mixins.CreateModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """
    GET   /api/maintenance/?status=&priority=&building=&open=true&search=
    POST  /api/maintenance/                 {room, description, priority, assignee, estimated_cost, blocks_room}
    PATCH /api/maintenance/{id}/            edit details while not done
    POST  /api/maintenance/{id}/start/      OPEN → IN_PROGRESS
    POST  /api/maintenance/{id}/complete/   {actual_cost} → DONE, room restored, expense recorded
    """

    building_lookup = "room__building"
    serializer_class = MaintenanceSerializer
    pagination_class = StandardPagination
    filterset_class = MaintenanceFilter
    search_fields = ["description", "assignee", "room__number"]
    ordering_fields = ["created_at", "priority", "status"]
    ordering = ["-created_at"]
    http_method_names = ["get", "post", "patch", "head", "options"]
    queryset = MaintenanceRequest.objects.select_related("room__building", "created_by", "expense")

    def create(self, request, *args, **kwargs):
        s = MaintenanceSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        req = services.create_maintenance(
            user=request.user, room_id=d["room"].pk, description=d["description"], priority=d["priority"],
            assignee=d.get("assignee", ""), estimated_cost=d.get("estimated_cost"),
            blocks_room=d.get("blocks_room", False),
        )
        return Response(MaintenanceSerializer(self.base_queryset().get(pk=req.pk)).data,
                        status=status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        req = self.get_object()
        if req.status == MaintenanceRequest.Status.DONE:
            raise ValidationError({"detail": "A completed request can't be edited."})
        s = MaintenanceUpdateSerializer(req, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save()
        return Response(MaintenanceSerializer(self.base_queryset().get(pk=req.pk)).data)

    def update(self, request, *args, **kwargs):
        return self.partial_update(request, *args, **kwargs)

    @action(detail=True, methods=["post"])
    def start(self, request, pk=None):
        self.get_object()
        s = StartMaintenanceSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        services.start_maintenance(user=request.user, request_id=pk, assignee=s.validated_data.get("assignee"))
        return Response(MaintenanceSerializer(self.base_queryset().get(pk=pk)).data)

    @action(detail=True, methods=["post"])
    def complete(self, request, pk=None):
        self.get_object()
        s = CompleteMaintenanceSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        services.complete_maintenance(user=request.user, request_id=pk, actual_cost=s.validated_data["actual_cost"])
        return Response(MaintenanceSerializer(self.base_queryset().get(pk=pk)).data)


# ----------------------------------------------------------------------- expenses
class ExpenseFilter(django_filters.FilterSet):
    month = django_filters.CharFilter(method="filter_month", label="YYYY-MM")
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")
    min_amount = django_filters.NumberFilter(field_name="amount", lookup_expr="gte")

    class Meta:
        model = Expense
        fields = ["building", "category"]

    def filter_month(self, qs, name, value):
        start, end = month_range(parse_month(value))
        return qs.filter(date__gte=start, date__lt=end)


class ExpenseViewSet(BuildingScopedMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin,
                     mixins.CreateModelMixin, viewsets.GenericViewSet):
    """
    GET  /api/expenses/?building=&category=&month=YYYY-MM&min_amount=
    POST /api/expenses/   {building, category, amount, date, description}
    GET  /api/expenses/summary/?month=YYYY-MM   totals by building and category
    """

    building_lookup = "building"
    serializer_class = ExpenseSerializer
    pagination_class = StandardPagination
    filterset_class = ExpenseFilter
    search_fields = ["description"]
    ordering_fields = ["date", "amount"]
    ordering = ["-date", "-id"]
    queryset = Expense.objects.select_related("building", "recorded_by")

    def create(self, request, *args, **kwargs):
        s = ExpenseSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        exp = services.record_expense(user=request.user, **{
            k: s.validated_data[k] for k in ("building", "category", "amount", "date", "description")})
        return Response(ExpenseSerializer(exp).data, status=status.HTTP_201_CREATED)

    @action(detail=False)
    def summary(self, request):
        month = parse_month(request.query_params.get("month"))
        start, end = month_range(month)
        qs = self.get_queryset().filter(date__gte=start, date__lt=end)
        rows = qs.values("building__id", "building__code", "category").annotate(total=Sum("amount")).order_by(
            "building__code", "category")
        by_category = qs.values("category").annotate(total=Sum("amount")).order_by("-total")
        return Response({
            "month": month.strftime("%Y-%m"),
            "total": qs.aggregate(t=Sum("amount"))["t"] or 0,
            "by_category": list(by_category),
            "by_building_category": list(rows),
        })


# ---------------------------------------------------------------- review requests
class ReviewRequestViewSet(BuildingScopedMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin,
                           mixins.CreateModelMixin, viewsets.GenericViewSet):
    """
    GET  /api/review-requests/?status=&building=&kind=
    POST /api/review-requests/                 manager submits {building, kind, title, message, amount?}
    POST /api/review-requests/{id}/respond/    owner only: {status, owner_comment}
    """

    building_lookup = "building"
    serializer_class = ReviewRequestSerializer
    pagination_class = StandardPagination
    filterset_fields = ["status", "building", "kind"]
    queryset = ReviewRequest.objects.select_related("building", "submitted_by", "reviewed_by")

    def create(self, request, *args, **kwargs):
        s = ReviewRequestSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        rr = services.submit_review(user=request.user, building=d["building"], kind=d["kind"], title=d["title"],
                                    message=d["message"], amount=d.get("amount"))
        return Response(ReviewRequestSerializer(rr).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], permission_classes=[IsOwner])
    def respond(self, request, pk=None):
        self.get_object()
        s = RespondReviewSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        rr = services.respond_review(user=request.user, review_id=pk, status=s.validated_data["status"],
                                     comment=s.validated_data.get("owner_comment", ""))
        return Response(ReviewRequestSerializer(rr).data)
