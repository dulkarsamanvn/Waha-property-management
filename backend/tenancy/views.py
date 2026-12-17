from datetime import timedelta
from urllib.parse import quote

import django_filters
from django.db import transaction
from django.db.models import Exists, Max, OuterRef, Q, Subquery
from django.shortcuts import get_object_or_404
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from audit.services import log_action
from core.access import accessible_building_ids, assert_building_access
from core.dates import today
from core.metrics import annotate_balance, oldest_unpaid_due_dates
from core.mixins import BuildingScopedMixin
from core.pagination import StandardPagination

from . import services
from .models import Agreement, Payment, Tenant
from .serializers import (
    AgreementSerializer,
    BulkReminderSerializer,
    CheckoutSerializer,
    OnboardingSerializer,
    OverdueSerializer,
    PaymentSerializer,
    RecordPaymentSerializer,
    RenewSerializer,
    RentChargeSerializer,
    TenantSerializer,
)


class OnboardingView(APIView):
    """
    POST /api/onboarding/   Scenario 2 in one transaction:
    {room, tenant{...}, agreement{start_date, end_date, frequency, rent_amount?, deposit?}, payment{...}?}
    """

    def post(self, request):
        s = OnboardingSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        ag = services.onboard_tenant(user=request.user, room_id=d["room"], tenant=d["tenant"],
                                     agreement=d["agreement"], payment=d.get("payment"))
        ag = annotate_balance(Agreement.objects.filter(pk=ag.pk), today()).select_related(
            "tenant", "room__building").get()
        return Response(AgreementSerializer(ag).data, status=status.HTTP_201_CREATED)


# ------------------------------------------------------------------------ tenants
class TenantViewSet(viewsets.ReadOnlyModelViewSet):
    """GET /api/tenants/?search=   tenants with an agreement in the user's buildings."""

    serializer_class = TenantSerializer
    pagination_class = StandardPagination
    search_fields = ["full_name", "phone", "email", "id_number"]
    ordering = ["full_name"]

    def get_queryset(self):
        qs = Tenant.objects.all()
        ids = accessible_building_ids(self.request.user)
        if ids is not None:
            qs = qs.filter(Exists(Agreement.objects.filter(tenant=OuterRef("pk"), room__building_id__in=ids)))
        return qs

    def retrieve(self, request, *args, **kwargs):
        tenant = self.get_object()  # 404 if outside the user's buildings
        data = TenantSerializer(tenant).data
        ags = annotate_balance(tenant.agreements.select_related("room__building", "tenant"), today())
        ids = accessible_building_ids(request.user)
        if ids is not None:
            ags = ags.filter(room__building_id__in=ids)
        data["agreements"] = AgreementSerializer(ags.order_by("-start_date"), many=True).data
        return Response(data)


# --------------------------------------------------------------------- agreements
class AgreementFilter(django_filters.FilterSet):
    building = django_filters.NumberFilter(field_name="room__building")
    expiring_within = django_filters.NumberFilter(method="filter_expiring", label="Active, ending within N days")
    search = django_filters.CharFilter(method="filter_search")

    class Meta:
        model = Agreement
        fields = ["status", "frequency", "building", "tenant", "room"]

    def filter_expiring(self, qs, name, days):
        return qs.filter(status=Agreement.Status.ACTIVE, end_date__gte=today(),
                         end_date__lte=today() + timedelta(days=int(days))).order_by("end_date")

    def filter_search(self, qs, name, value):
        return qs.filter(Q(tenant__full_name__icontains=value) | Q(room__number__icontains=value))


class AgreementViewSet(BuildingScopedMixin, viewsets.ReadOnlyModelViewSet):
    """
    GET  /api/agreements/?status=&building=&expiring_within=&search=
    GET  /api/agreements/{id}/            agreement + rent charges + payments + balance
    POST /api/agreements/{id}/renew/      {end_date, rent_amount?, frequency?, deposit?}
    POST /api/agreements/{id}/checkout/   {checkout_date}
    POST /api/agreements/{id}/remind/     logs a reminder, returns a WhatsApp link
    POST /api/agreements/remind-bulk/     {agreements: [ids]} reminders for many tenants at once
    """

    building_lookup = "room__building"
    serializer_class = AgreementSerializer
    pagination_class = StandardPagination
    filterset_class = AgreementFilter
    ordering_fields = ["end_date", "start_date", "rent_amount"]

    def base_queryset(self):
        # balance is computed per request, relative to today's date
        return annotate_balance(Agreement.objects.select_related("tenant", "room__building"), today())

    def retrieve(self, request, *args, **kwargs):
        ag = self.get_object()
        data = AgreementSerializer(ag).data
        data["tenant_detail"] = TenantSerializer(ag.tenant).data
        data["charges"] = RentChargeSerializer(ag.charges.order_by("due_date"), many=True).data
        data["payments"] = PaymentSerializer(
            ag.payments.select_related("recorded_by", "agreement__tenant", "agreement__room__building"), many=True
        ).data
        oldest = oldest_unpaid_due_dates([ag.pk], {ag.pk: ag.paid_to_date}, today()).get(ag.pk)
        data["oldest_unpaid_due"] = oldest
        data["days_overdue"] = (today() - oldest).days if oldest else 0
        return Response(data)

    @action(detail=True, methods=["post"])
    def renew(self, request, pk=None):
        self.get_object()  # 403/404 first
        s = RenewSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        new = services.renew_agreement(user=request.user, agreement_id=pk, **s.validated_data)
        return Response(AgreementSerializer(new).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def checkout(self, request, pk=None):
        self.get_object()
        s = CheckoutSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        return Response(services.checkout_agreement(user=request.user, agreement_id=pk, **s.validated_data))

    @action(detail=True, methods=["post"])
    def remind(self, request, pk=None):
        ag = self.get_object()
        item = _reminder(ag)
        log_action(request.user, "REMINDER_SENT", "Agreement", ag.pk, building=ag.room.building,
                   tenant=ag.tenant.full_name, balance=str(item["balance"]))
        return Response({"whatsapp_url": item["whatsapp_url"], "message": item["message"]})

    @action(detail=False, methods=["post"], url_path="remind-bulk")
    def remind_bulk(self, request):
        """
        POST /api/agreements/remind-bulk/  {"agreements": [ids]}
        Every id must be in the user's buildings (else 403, nothing is logged).
        Tenants with nothing owed are skipped. Returns one WhatsApp link per reminder.
        """
        s = BulkReminderSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        ids = set(s.validated_data["agreements"])
        agreements = list(self.get_queryset().filter(pk__in=ids))
        if len(agreements) != len(ids):
            # scoped queryset hides other managers' agreements: tell apart "no access" from "no such id"
            if Agreement.objects.filter(pk__in=ids).count() != len(agreements):
                raise PermissionDenied("You do not have access to one or more of these agreements.")
            raise ValidationError({"agreements": "One or more agreements do not exist."})

        sent, skipped = [], []
        with transaction.atomic():
            for ag in sorted(agreements, key=lambda a: -a.balance):
                if ag.balance <= 0:
                    skipped.append({"agreement": ag.pk, "tenant": ag.tenant.full_name, "reason": "Nothing owed"})
                    continue
                item = _reminder(ag)
                log_action(request.user, "REMINDER_SENT", "Agreement", ag.pk, building=ag.room.building,
                           tenant=ag.tenant.full_name, balance=str(item["balance"]), bulk=True)
                sent.append(item)
        return Response({"sent": sent, "skipped": skipped})


def _reminder(ag):
    """WhatsApp reminder text and link for one agreement (ag must carry the balance annotation)."""
    balance = max(ag.balance, 0)
    text = (f"Dear {ag.tenant.full_name}, this is a reminder from Waha Residences that AED {balance:,.2f} "
            f"is due for room {ag.room.number}, {ag.room.building.name}. Thank you.")
    phone = "".join(ch for ch in ag.tenant.phone if ch.isdigit())
    return {
        "agreement": ag.pk, "tenant": ag.tenant.full_name, "phone": ag.tenant.phone,
        "building_code": ag.room.building.code, "room_number": ag.room.number, "balance": balance,
        "message": text, "whatsapp_url": f"https://wa.me/{phone}?text={quote(text)}",
    }


# ----------------------------------------------------------------------- payments
class PaymentFilter(django_filters.FilterSet):
    building = django_filters.NumberFilter(field_name="agreement__room__building")
    date_from = django_filters.DateFilter(field_name="paid_on", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="paid_on", lookup_expr="lte")

    class Meta:
        model = Payment
        fields = ["agreement", "method", "building"]


class PaymentViewSet(BuildingScopedMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin,
                     mixins.CreateModelMixin, viewsets.GenericViewSet):
    """
    GET  /api/payments/?building=&agreement=&method=&date_from=&date_to=   recent payments
    POST /api/payments/   {agreement, amount, paid_on, method, reference?}  (Scenario 3)
    GET  /api/payments/overdue/?building=&search=   tenants with a balance, largest first
    """

    building_lookup = "agreement__room__building"
    serializer_class = PaymentSerializer
    pagination_class = StandardPagination
    filterset_class = PaymentFilter
    search_fields = ["agreement__tenant__full_name", "agreement__room__number", "reference"]
    queryset = Payment.objects.select_related("recorded_by", "agreement__tenant", "agreement__room__building")

    def create(self, request, *args, **kwargs):
        s = RecordPaymentSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        ag = get_object_or_404(Agreement.objects.select_related("room"), pk=d["agreement"])
        assert_building_access(request.user, ag.room.building_id)
        payment = services.record_payment(user=request.user, agreement_id=ag.pk, amount=d["amount"],
                                          paid_on=d["paid_on"], method=d["method"],
                                          reference=d.get("reference", ""))
        payment = self.queryset.get(pk=payment.pk)
        data = PaymentSerializer(payment).data
        data["new_balance"] = annotate_balance(Agreement.objects.filter(pk=ag.pk), today()).get().balance
        return Response(data, status=status.HTTP_201_CREATED)

    @action(detail=False)
    def overdue(self, request):
        qs = annotate_balance(Agreement.objects.select_related("tenant", "room__building"), today())
        ids = accessible_building_ids(request.user)
        if ids is not None:
            qs = qs.filter(room__building_id__in=ids)
        if building := request.query_params.get("building"):
            qs = qs.filter(room__building_id=building)
        if search := request.query_params.get("search", "").strip():
            qs = qs.filter(Q(tenant__full_name__icontains=search) | Q(room__number__icontains=search))
        qs = qs.filter(balance__gt=0).annotate(
            last_payment_on=Subquery(Payment.objects.filter(agreement=OuterRef("pk"))
                                     .values("agreement").annotate(m=Max("paid_on")).values("m")[:1])
        ).order_by("-balance", "id")

        page = self.paginate_queryset(qs)
        oldest = oldest_unpaid_due_dates([a.pk for a in page], {a.pk: a.paid_to_date for a in page}, today())
        for a in page:
            a.oldest_unpaid_due = oldest.get(a.pk)
            a.days_overdue = (today() - a.oldest_unpaid_due).days if a.oldest_unpaid_due else 0
        return self.get_paginated_response(OverdueSerializer(page, many=True).data)
