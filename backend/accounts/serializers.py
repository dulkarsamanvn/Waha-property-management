from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed

from properties.models import Building

from .models import User


class BuildingRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Building
        fields = ["id", "code", "name"]


class UserSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    buildings = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "email", "name", "role", "buildings"]

    def get_name(self, user):
        return user.get_full_name() or user.username

    def get_buildings(self, user):
        qs = Building.objects.filter(is_active=True) if user.is_owner else user.buildings.filter(is_active=True)
        return BuildingRefSerializer(qs.order_by("code"), many=True).data


class LoginSerializer(serializers.Serializer):
    """Checks {email, password} and returns the user. The view then starts the session."""

    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate(self, attrs):
        email = attrs["email"].strip().lower()
        match = User.objects.filter(email__iexact=email).only("username").first()
        user = authenticate(
            self.context.get("request"),
            username=match.username if match else email,
            password=attrs["password"],
        )
        if user is None or not user.is_active:
            raise AuthenticationFailed("Invalid email or password.")
        attrs["user"] = user
        return attrs


class ManagerSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    buildings = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "email", "name", "first_name", "last_name", "is_active", "last_login", "buildings"]

    def get_buildings(self, user):
        return BuildingRefSerializer([b for b in user.buildings.all() if b.is_active], many=True).data

    def get_name(self, user):
        return user.get_full_name() or user.username


class AssignmentSerializer(serializers.ModelSerializer):
    """Building ↔ manager. Only `manager` is writable."""

    manager = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(role=User.Role.MANAGER, is_active=True), allow_null=True
    )
    manager_name = serializers.SerializerMethodField()

    class Meta:
        model = Building
        fields = ["id", "code", "name", "area", "manager", "manager_name"]
        read_only_fields = ["id", "code", "name", "area"]

    def get_manager_name(self, b):
        return b.manager.get_full_name() if b.manager else None


class CreateManagerSerializer(serializers.Serializer):
    """Owner adds a building manager, optionally handing them buildings straight away."""

    first_name = serializers.CharField(min_length=2, max_length=150)
    last_name = serializers.CharField(min_length=1, max_length=150)
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(write_only=True, min_length=8, max_length=128, trim_whitespace=False)
    buildings = serializers.PrimaryKeyRelatedField(queryset=Building.objects.filter(is_active=True), many=True, required=False)

    def validate_email(self, value):
        value = value.lower()
        if User.objects.filter(email__iexact=value).exists() or User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("A user with this email already exists.")
        return value

    def validate(self, attrs):
        # Django's password rules (length, common passwords, too similar to the name or email, all numeric)
        candidate = User(username=attrs["email"], email=attrs["email"],
                         first_name=attrs["first_name"], last_name=attrs["last_name"])
        try:
            validate_password(attrs["password"], user=candidate)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)})
        return attrs


class UpdateManagerSerializer(serializers.Serializer):
    """Owner edits a manager. A new password is optional (leave it out to keep the current one)."""

    first_name = serializers.CharField(min_length=2, max_length=150, required=False)
    last_name = serializers.CharField(min_length=1, max_length=150, required=False)
    email = serializers.EmailField(max_length=254, required=False)
    password = serializers.CharField(write_only=True, min_length=8, max_length=128, required=False,
                                     allow_blank=True, trim_whitespace=False)

    def validate_email(self, value):
        value = value.lower()
        manager = self.context["manager"]
        taken = User.objects.filter(email__iexact=value).exclude(pk=manager.pk).exists() or \
            User.objects.filter(username__iexact=value).exclude(pk=manager.pk).exists()
        if taken:
            raise serializers.ValidationError("A user with this email already exists.")
        return value

    def validate(self, attrs):
        if attrs.get("password"):
            m = self.context["manager"]
            candidate = User(username=attrs.get("email", m.email), email=attrs.get("email", m.email),
                             first_name=attrs.get("first_name", m.first_name), last_name=attrs.get("last_name", m.last_name))
            try:
                validate_password(attrs["password"], user=candidate)
            except DjangoValidationError as exc:
                raise serializers.ValidationError({"password": list(exc.messages)})
        else:
            attrs.pop("password", None)
        return attrs


class DeactivateManagerSerializer(serializers.Serializer):
    """Where the manager's buildings go: another active manager, or null to leave them unassigned (owner only)."""

    reassign_to = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(role=User.Role.MANAGER, is_active=True), required=False, allow_null=True)


class ChangePasswordSerializer(serializers.Serializer):
    """Signed-in user changes their own password; the current one is required."""

    current_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password = serializers.CharField(write_only=True, min_length=8, max_length=128, trim_whitespace=False)

    def validate_current_password(self, value):
        if not self.context["user"].check_password(value):
            raise serializers.ValidationError("Current password is incorrect.")
        return value

    def validate(self, attrs):
        user = self.context["user"]
        if attrs["new_password"] == attrs["current_password"]:
            raise serializers.ValidationError({"new_password": "Choose a password different from the current one."})
        try:
            validate_password(attrs["new_password"], user=user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"new_password": list(exc.messages)})
        return attrs


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)


class PasswordResetConfirmSerializer(serializers.Serializer):
    """uid + token come from the emailed link; both are checked before the password is changed."""

    uid = serializers.CharField(max_length=64)
    token = serializers.CharField(max_length=128)
    new_password = serializers.CharField(write_only=True, min_length=8, max_length=128, trim_whitespace=False)

    INVALID = "This reset link is invalid or has expired. Request a new one."

    def validate(self, attrs):
        from django.contrib.auth.tokens import default_token_generator
        from django.utils.encoding import force_str
        from django.utils.http import urlsafe_base64_decode

        try:
            user = User.objects.get(pk=force_str(urlsafe_base64_decode(attrs["uid"])), is_active=True)
        except (User.DoesNotExist, ValueError, TypeError, OverflowError):
            user = None
        if user is None or not default_token_generator.check_token(user, attrs["token"]):
            raise serializers.ValidationError({"detail": self.INVALID})
        try:
            validate_password(attrs["new_password"], user=user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"new_password": list(exc.messages)})
        attrs["user"] = user
        return attrs
