from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from accounts.views import (
    AssignmentViewSet,
    ChangePasswordView,
    CsrfView,
    LoginView,
    LogoutView,
    ManagerViewSet,
    MeView,
    PasswordResetConfirmView,
    PasswordResetRequestView,
    RefreshView,
)
from assistant.views import AskView
from core.views import ActivityViewSet, AlertsView, DashboardView, FinanceView
from operations.views import ExpenseViewSet, MaintenanceViewSet, ReviewRequestViewSet
from properties.views import BuildingViewSet, RoomViewSet
from tenancy.views import AgreementViewSet, OnboardingView, PaymentViewSet, TenantViewSet


def health(request):
    return JsonResponse({"status": "ok"})


router = DefaultRouter()
router.register("buildings", BuildingViewSet, basename="building")
router.register("rooms", RoomViewSet, basename="room")
router.register("tenants", TenantViewSet, basename="tenant")
router.register("agreements", AgreementViewSet, basename="agreement")
router.register("payments", PaymentViewSet, basename="payment")
router.register("maintenance", MaintenanceViewSet, basename="maintenance")
router.register("expenses", ExpenseViewSet, basename="expense")
router.register("review-requests", ReviewRequestViewSet, basename="review-request")
router.register("activity", ActivityViewSet, basename="activity")
router.register("managers", ManagerViewSet, basename="manager")
router.register("assignments", AssignmentViewSet, basename="assignment")

api_urlpatterns = [
    path("health/", health),
    # auth
    path("auth/csrf/", CsrfView.as_view(), name="csrf"),
    path("auth/login/", LoginView.as_view(), name="login"),
    path("auth/password-reset/", PasswordResetRequestView.as_view(), name="password-reset"),
    path("auth/password-reset/confirm/", PasswordResetConfirmView.as_view(), name="password-reset-confirm"),
    path("auth/refresh/", RefreshView.as_view(), name="refresh"),
    path("auth/logout/", LogoutView.as_view(), name="logout"),
    path("me/", MeView.as_view(), name="me"),
    path("assistant/ask/", AskView.as_view(), name="assistant-ask"),
    path("me/password/", ChangePasswordView.as_view(), name="change-password"),
    # workflows + reports
    path("onboarding/", OnboardingView.as_view(), name="onboarding"),
    path("dashboard/", DashboardView.as_view(), name="dashboard"),
    path("reports/alerts/", AlertsView.as_view(), name="alerts"),
    path("reports/finance/", FinanceView.as_view(), name="finance"),
    path("", include(router.urls)),
]

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include(api_urlpatterns)),
]
