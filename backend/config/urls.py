from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from accounts.views import (
    AssignmentViewSet,
    CsrfView,
    LoginView,
    LogoutView,
    ManagerViewSet,
    MeView,
    RefreshView,
)
from properties.views import BuildingViewSet


def health(request):
    return JsonResponse({"status": "ok"})


router = DefaultRouter()
router.register("buildings", BuildingViewSet, basename="building")
router.register("managers", ManagerViewSet, basename="manager")
router.register("assignments", AssignmentViewSet, basename="assignment")

api_urlpatterns = [
    path("health/", health),
    path("auth/csrf/", CsrfView.as_view(), name="csrf"),
    path("auth/login/", LoginView.as_view(), name="login"),
    path("auth/refresh/", RefreshView.as_view(), name="refresh"),
    path("auth/logout/", LogoutView.as_view(), name="logout"),
    path("me/", MeView.as_view(), name="me"),
    path("", include(router.urls)),
]

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include(api_urlpatterns)),
]
