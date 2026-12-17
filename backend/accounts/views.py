from django.conf import settings
from django.contrib.auth.models import update_last_login
from django.db import transaction
from django.middleware.csrf import rotate_token
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from rest_framework import mixins, viewsets
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken

from audit.services import log_action
from core.permissions import IsOwner
from properties.models import Building

from .cookies import clear_auth_cookies, set_auth_cookies
from .models import User
from .serializers import AssignmentSerializer, LoginSerializer, ManagerSerializer, UserSerializer


class PublicAuthView(APIView):
    """Base for login/refresh/logout: no authentication needed, failures answer 401."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def get_authenticate_header(self, request):
        return 'Bearer realm="api"'


@method_decorator(ensure_csrf_cookie, name="get")
class CsrfView(PublicAuthView):
    """GET /api/auth/csrf/  sets the csrftoken cookie. The SPA calls it once on start-up."""

    def get(self, request):
        return Response(status=204)


@method_decorator(csrf_protect, name="post")
class LoginView(PublicAuthView):
    """
    POST /api/auth/login/  {email, password}  → {user}
    Sets two httpOnly cookies: access_token (15 min) and refresh_token (7 days).
    The tokens are never in the response body, so JavaScript cannot read them.
    """

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"  # rate set in settings: slows password guessing

    def post(self, request):
        serializer = LoginSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]

        refresh = RefreshToken.for_user(user)
        update_last_login(None, user)
        rotate_token(request)  # new CSRF token after login
        log_action(user, "LOGIN", "User", user.pk)

        response = Response({"user": UserSerializer(user).data})
        set_auth_cookies(response, access=str(refresh.access_token), refresh=str(refresh))
        return response


@method_decorator(csrf_protect, name="post")
class RefreshView(PublicAuthView):
    """
    POST /api/auth/refresh/  (no body) reads the refresh_token cookie and sets new cookies.
    The refresh token is rotated and the old one blacklisted, so a stolen one works at most once.
    """

    def post(self, request):
        raw = request.COOKIES.get(settings.JWT_REFRESH_COOKIE["key"])
        if not raw:
            return Response({"detail": "Not signed in."}, status=401)

        serializer = TokenRefreshSerializer(data={"refresh": raw})
        try:
            serializer.is_valid(raise_exception=True)
        except (TokenError, InvalidToken, AuthenticationFailed):  # expired, blacklisted, user deactivated
            response = Response({"detail": "Session expired. Please sign in again."}, status=401)
            clear_auth_cookies(response)
            return response

        data = serializer.validated_data
        response = Response(status=204)
        set_auth_cookies(response, access=data["access"], refresh=data.get("refresh"))
        return response


@method_decorator(csrf_protect, name="post")
class LogoutView(PublicAuthView):
    """POST /api/auth/logout/  blacklists the refresh token and deletes both cookies."""

    def post(self, request):
        raw = request.COOKIES.get(settings.JWT_REFRESH_COOKIE["key"])
        if raw:
            try:
                RefreshToken(raw).blacklist()
            except TokenError:
                pass  # already expired or blacklisted
        response = Response(status=204)
        clear_auth_cookies(response)
        return response


class MeView(APIView):
    """GET /api/me/  current user, role and the buildings they can access."""

    def get(self, request):
        return Response(UserSerializer(request.user).data)


class ManagerViewSet(viewsets.ReadOnlyModelViewSet):
    """GET /api/managers/  owner only: managers and their buildings."""

    permission_classes = [IsOwner]
    serializer_class = ManagerSerializer
    pagination_class = None
    queryset = User.objects.filter(role=User.Role.MANAGER, is_active=True).prefetch_related("buildings").order_by(
        "first_name"
    )


class AssignmentViewSet(mixins.ListModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """
    GET   /api/assignments/                 owner only: every building with its manager
    PATCH /api/assignments/{building_id}/   owner only: {"manager": <user id>} moves the building
    """

    permission_classes = [IsOwner]
    serializer_class = AssignmentSerializer
    pagination_class = None
    queryset = Building.objects.select_related("manager").order_by("code")
    http_method_names = ["get", "patch", "head", "options"]

    @transaction.atomic
    def perform_update(self, serializer):
        old = serializer.instance.manager
        building = serializer.save()
        new = building.manager
        log_action(
            self.request.user, "BUILDING_REASSIGNED", "Building", building.pk, building=building,
            code=building.code,
            from_manager=old.get_full_name() if old else None,
            to_manager=new.get_full_name() if new else None,
        )
