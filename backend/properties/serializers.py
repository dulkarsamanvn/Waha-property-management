from decimal import Decimal

from rest_framework import serializers

from accounts.models import User

from .models import Building, Room


class BuildingSerializer(serializers.ModelSerializer):
    manager_name = serializers.SerializerMethodField()

    class Meta:
        model = Building
        fields = ["id", "code", "name", "area", "floors", "manager", "manager_name"]

    def get_manager_name(self, b):
        return b.manager.get_full_name() if b.manager else None


class RoomListSerializer(serializers.ModelSerializer):
    """One tile in the room grid. tenant_name/agreement come from annotations (no N+1)."""

    building_code = serializers.CharField(source="building.code", read_only=True)
    tenant_name = serializers.CharField(read_only=True, allow_null=True)
    agreement_id = serializers.IntegerField(read_only=True, allow_null=True)
    agreement_end = serializers.DateField(read_only=True, allow_null=True)

    class Meta:
        model = Room
        fields = ["id", "building", "building_code", "number", "floor", "room_type", "monthly_rent", "status",
                  "tenant_name", "agreement_id", "agreement_end"]


class CreateBuildingSerializer(serializers.Serializer):
    """Owner adds a building. Rooms are generated from a per-floor layout (each floor the same)."""

    code = serializers.RegexField(r"^[A-Za-z]{1,4}-\d{1,4}$", max_length=10,
                                  error_messages={"invalid": "Use a code like WR-10."})
    name = serializers.CharField(min_length=3, max_length=100)
    area = serializers.CharField(min_length=2, max_length=100)
    manager = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(role=User.Role.MANAGER, is_active=True), required=False, allow_null=True)
    floors = serializers.IntegerField(min_value=1, max_value=80)
    studios_per_floor = serializers.IntegerField(min_value=0, max_value=99, default=0)
    one_br_per_floor = serializers.IntegerField(min_value=0, max_value=99, default=0)
    two_br_per_floor = serializers.IntegerField(min_value=0, max_value=99, default=0)
    studio_rent = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("1"), required=False, allow_null=True)
    one_br_rent = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("1"), required=False, allow_null=True)
    two_br_rent = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("1"), required=False, allow_null=True)

    MAX_ROOMS = 3000

    def validate_code(self, value):
        value = value.upper()
        if Building.objects.filter(code__iexact=value).exists():
            raise serializers.ValidationError(f"Building {value} already exists.")
        return value

    def validate(self, attrs):
        per_floor = attrs["studios_per_floor"] + attrs["one_br_per_floor"] + attrs["two_br_per_floor"]
        if per_floor == 0:
            raise serializers.ValidationError({"studios_per_floor": "Add at least one room per floor."})
        if per_floor > 99:
            raise serializers.ValidationError({"studios_per_floor": "At most 99 rooms per floor (room numbers are FFUU)."})
        if per_floor * attrs["floors"] > self.MAX_ROOMS:
            raise serializers.ValidationError({"floors": f"At most {self.MAX_ROOMS} rooms per building."})
        errors = {}
        for count_key, rent_key in (("studios_per_floor", "studio_rent"), ("one_br_per_floor", "one_br_rent"),
                                    ("two_br_per_floor", "two_br_rent")):
            if attrs[count_key] and not attrs.get(rent_key):
                errors[rent_key] = "Enter the monthly rent for this room type."
        if errors:
            raise serializers.ValidationError(errors)
        return attrs

    def layout(self):
        d = self.validated_data
        return {
            Room.RoomType.STUDIO: (d["studios_per_floor"], d.get("studio_rent")),
            Room.RoomType.ONE_BR: (d["one_br_per_floor"], d.get("one_br_rent")),
            Room.RoomType.TWO_BR: (d["two_br_per_floor"], d.get("two_br_rent")),
        }


class UpdateBuildingSerializer(serializers.Serializer):
    code = serializers.RegexField(r"^[A-Za-z]{1,4}-\d{1,4}$", max_length=10, required=False,
                                  error_messages={"invalid": "Use a code like WR-10."})
    name = serializers.CharField(min_length=3, max_length=100, required=False)
    area = serializers.CharField(min_length=2, max_length=100, required=False)

    def validate_code(self, value):
        value = value.upper()
        building = self.context["building"]
        if Building.objects.filter(code__iexact=value).exclude(pk=building.pk).exists():
            raise serializers.ValidationError(f"Building {value} already exists.")
        return value
