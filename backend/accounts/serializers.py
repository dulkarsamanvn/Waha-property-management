from django.contrib.auth import authenticate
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
        qs = Building.objects.all() if user.is_owner else user.buildings.all()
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
    buildings = BuildingRefSerializer(many=True, read_only=True)

    class Meta:
        model = User
        fields = ["id", "email", "name", "buildings"]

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
