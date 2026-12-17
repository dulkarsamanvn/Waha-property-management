from rest_framework import serializers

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
