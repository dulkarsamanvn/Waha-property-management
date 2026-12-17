import logging

from django.conf import settings
from django.contrib.auth.models import update_last_login
from django.db import transaction
from django.middleware.csrf import rotate_token
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import AuthenticationFailed, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

from audit.services import log_action
from core.permissions import IsOwner
from properties.models import Building
from properties import history
from properties.services import set_manager

from .cookies import clear_auth_cookies, set_auth_cookies
from .emails import send_password_reset
from .models import User
from .serializers import (
    AssignmentSerializer,
    ChangePasswordSerializer,
    CreateManagerSerializer,
    DeactivateManagerSerializer,
    LoginSerializer,
    ManagerSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    UpdateManagerSerializer,
    UserSerializer,
)

logger = logging.getLogger(__name__)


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


@method_decorator(csrf_protect, name="post")
class PasswordResetRequestView(PublicAuthView):
    """
    POST /api/auth/password-reset/  {email}
    Always answers the same way, whether or not the email has an account, so it cannot be used to find
    out who has one. Active users get an email with a one-hour, single-use link.
    """

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset"

    def post(self, request):
        s = PasswordResetRequestSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        user = User.objects.filter(email__iexact=s.validated_data["email"], is_active=True).first()
        if user:
            try:
                send_password_reset(user)
                log_action(user, "PASSWORD_RESET_REQUESTED", "User", user.pk)
            except Exception:  # never reveal delivery problems (or the account) to the caller
                logger.exception("Password reset email to user %s failed", user.pk)
        return Response({"detail": "If an account exists for that email, a reset link is on its way."})


@method_decorator(csrf_protect, name="post")
class PasswordResetConfirmView(PublicAuthView):
    """
    POST /api/auth/password-reset/confirm/  {uid, token, new_password}
    Sets the new password and signs out every session. The link stops working once used, because the
    token depends on the password hash.
    """

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset"

    @transaction.atomic
    def post(self, request):
        s = PasswordResetConfirmSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        user = s.validated_data["user"]
        user.set_password(s.validated_data["new_password"])
        user.save(update_fields=["password"])
        _end_sessions(user)
        log_action(user, "PASSWORD_RESET", "User", user.pk)
        return Response(status=204)


class MeView(APIView):
    """GET /api/me/  current user, role and the buildings they can access."""

    def get(self, request):
        return Response(UserSerializer(request.user).data)


class ChangePasswordView(APIView):
    """
    POST /api/me/password/  {current_password, new_password}
    Every other session is signed out (their refresh tokens are blacklisted); this browser gets fresh
    cookies so the user stays signed in here.
    """

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password"  # slows guessing of the current password from a hijacked session

    @transaction.atomic
    def post(self, request):
        user = request.user
        s = ChangePasswordSerializer(data=request.data, context={"user": user})
        s.is_valid(raise_exception=True)
        user.set_password(s.validated_data["new_password"])
        user.save(update_fields=["password"])
        _end_sessions(user)
        log_action(user, "PASSWORD_CHANGED", "User", user.pk)
        refresh = RefreshToken.for_user(user)
        response = Response(status=204)
        set_auth_cookies(response, access=str(refresh.access_token), refresh=str(refresh))
        return response


class ManagerViewSet(mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    """
    Owner only.
    GET   /api/managers/?status=inactive   active managers (default) or deactivated ones
    POST  /api/managers/                   {first_name, last_name, email, password, buildings?: [ids]}
    PATCH /api/managers/{id}/              {first_name?, last_name?, email?, password?}
    POST  /api/managers/{id}/deactivate/   {reassign_to: id | null}; signs the manager out everywhere
    POST  /api/managers/{id}/activate/
    GET   /api/managers/{id}/history/      buildings managed over time, payments credited to each period
    """

    permission_classes = [IsOwner]
    serializer_class = ManagerSerializer
    pagination_class = None

    def get_queryset(self):
        qs = User.objects.filter(role=User.Role.MANAGER).prefetch_related("buildings").order_by("first_name")
        if self.action == "list":
            qs = qs.filter(is_active=self.request.query_params.get("status") != "inactive")
        return qs

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        s = CreateManagerSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        manager = User.objects.create_user(
            username=d["email"], email=d["email"], password=d["password"],
            first_name=d["first_name"], last_name=d["last_name"], role=User.Role.MANAGER,
        )
        log_action(request.user, "MANAGER_CREATED", "User", manager.pk, manager=manager.get_full_name(), email=manager.email)
        for building in d.get("buildings", []):
            _reassign(request.user, building, manager)
        return Response(ManagerSerializer(self.get_queryset().get(pk=manager.pk)).data, status=201)

    @transaction.atomic
    def partial_update(self, request, *args, **kwargs):
        manager = self.get_object()
        s = UpdateManagerSerializer(data=request.data, context={"manager": manager})
        s.is_valid(raise_exception=True)
        d = dict(s.validated_data)
        password = d.pop("password", None)
        if "email" in d:
            d["username"] = d["email"]  # the email is the sign-in name
        changed = sorted(k for k, v in d.items() if getattr(manager, k) != v and k != "username")
        for k, v in d.items():
            setattr(manager, k, v)
        if password:
            manager.set_password(password)
            changed.append("password")
            _end_sessions(manager)  # a reset password signs out existing sessions
        manager.save()
        if changed:
            log_action(request.user, "MANAGER_UPDATED", "User", manager.pk, manager=manager.get_full_name(), changed=changed)
        return Response(ManagerSerializer(self.get_queryset().get(pk=manager.pk)).data)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def deactivate(self, request, pk=None):
        manager = self.get_object()
        if not manager.is_active:
            raise ValidationError({"detail": "This manager is already deactivated."})
        s = DeactivateManagerSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        successor = s.validated_data.get("reassign_to")
        if successor and successor.pk == manager.pk:
            raise ValidationError({"reassign_to": "Choose a different manager."})
        buildings = list(Building.objects.filter(manager=manager))
        for building in buildings:
            _reassign(request.user, building, successor)
        manager.is_active = False
        manager.save(update_fields=["is_active"])
        _end_sessions(manager)
        log_action(request.user, "MANAGER_DEACTIVATED", "User", manager.pk, manager=manager.get_full_name(),
                   buildings=[b.code for b in buildings], to_manager=successor.get_full_name() if successor else None)
        return Response(ManagerSerializer(self.get_queryset().get(pk=manager.pk)).data)

    @action(detail=True, methods=["get"])
    def history(self, request, pk=None):
        manager = self.get_object()
        today = timezone.localdate()
        periods = [history.serialize_period(p, today)
                   for p in history.with_credit(history.periods_qs().filter(manager=manager))]
        return Response({
            "manager": manager.id,
            "manager_name": manager.get_full_name(),
            "total_collected": sum(p["collected"] for p in periods),
            "total_payments": sum(p["payments"] for p in periods),
            "credited_this_month": history.credited_this_month(today).get(manager.id, 0.0),
            "periods": periods,
        })

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def activate(self, request, pk=None):
        manager = self.get_object()
        if manager.is_active:
            raise ValidationError({"detail": "This manager is already active."})
        manager.is_active = True
        manager.save(update_fields=["is_active"])
        log_action(request.user, "MANAGER_ACTIVATED", "User", manager.pk, manager=manager.get_full_name())
        return Response(ManagerSerializer(self.get_queryset().get(pk=manager.pk)).data)


def _reassign(user, building, manager):
    set_manager(user=user, building=building, manager=manager)


def _end_sessions(user):
    """Blacklist every refresh token, so no session can be renewed. Requests with a still-valid access token
    are refused too, because authentication rejects inactive users; a password reset relies on the blacklist."""
    for token in OutstandingToken.objects.filter(user=user):
        BlacklistedToken.objects.get_or_create(token=token)


class AssignmentViewSet(mixins.ListModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """
    GET   /api/assignments/                 owner only: every building with its manager
    PATCH /api/assignments/{building_id}/   owner only: {"manager": <user id>} moves the building
    """

    permission_classes = [IsOwner]
    serializer_class = AssignmentSerializer
    pagination_class = None
    queryset = Building.objects.filter(is_active=True).select_related("manager").order_by("code")
    http_method_names = ["get", "patch", "head", "options"]

    def perform_update(self, serializer):
        # through set_manager, so the assignment history gets a new period
        manager = serializer.validated_data.get("manager", serializer.instance.manager)
        set_manager(user=self.request.user, building=serializer.instance, manager=manager)
        serializer.instance.refresh_from_db()
