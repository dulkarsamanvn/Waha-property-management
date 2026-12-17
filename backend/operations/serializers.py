from decimal import Decimal

from rest_framework import serializers

from properties.models import Building

from .models import Expense, MaintenanceRequest, ReviewRequest

MONEY = {"max_digits": 12, "decimal_places": 2}


class MaintenanceSerializer(serializers.ModelSerializer):
    room_number = serializers.CharField(source="room.number", read_only=True)
    room_status = serializers.CharField(source="room.status", read_only=True)
    building = serializers.IntegerField(source="room.building_id", read_only=True)
    building_code = serializers.CharField(source="room.building.code", read_only=True)
    created_by_name = serializers.CharField(source="created_by.get_full_name", read_only=True, default=None)
    expense_id = serializers.IntegerField(source="expense.id", read_only=True, default=None)

    class Meta:
        model = MaintenanceRequest
        fields = ["id", "room", "room_number", "room_status", "building", "building_code", "description",
                  "priority", "assignee", "status", "blocks_room", "previous_room_status", "estimated_cost",
                  "actual_cost", "created_by_name", "created_at", "completed_at", "expense_id"]
        read_only_fields = ["status", "previous_room_status", "actual_cost", "completed_at"]
        extra_kwargs = {
            "description": {"min_length": 5},
            "estimated_cost": {"min_value": Decimal("0")},
        }


class MaintenanceUpdateSerializer(serializers.ModelSerializer):
    """PATCH while the request is not done: description, priority, assignee, estimated cost."""

    class Meta:
        model = MaintenanceRequest
        fields = ["description", "priority", "assignee", "estimated_cost"]
        extra_kwargs = {"estimated_cost": {"min_value": Decimal("0")}}


class CompleteMaintenanceSerializer(serializers.Serializer):
    actual_cost = serializers.DecimalField(min_value=Decimal("0"), **MONEY)


class StartMaintenanceSerializer(serializers.Serializer):
    assignee = serializers.CharField(required=False, allow_blank=True, max_length=100)


class ExpenseSerializer(serializers.ModelSerializer):
    building = serializers.PrimaryKeyRelatedField(queryset=Building.objects.filter(is_active=True))
    building_code = serializers.CharField(source="building.code", read_only=True)
    recorded_by_name = serializers.CharField(source="recorded_by.get_full_name", read_only=True, default=None)

    class Meta:
        model = Expense
        fields = ["id", "building", "building_code", "category", "amount", "date", "description",
                  "maintenance_request", "recorded_by_name", "created_at"]
        read_only_fields = ["maintenance_request"]
        extra_kwargs = {"amount": {"min_value": Decimal("0.01")}, "description": {"min_length": 3}}


class ReviewRequestSerializer(serializers.ModelSerializer):
    building = serializers.PrimaryKeyRelatedField(queryset=Building.objects.filter(is_active=True))
    building_code = serializers.CharField(source="building.code", read_only=True)
    submitted_by_name = serializers.CharField(source="submitted_by.get_full_name", read_only=True)
    reviewed_by_name = serializers.CharField(source="reviewed_by.get_full_name", read_only=True, default=None)

    class Meta:
        model = ReviewRequest
        fields = ["id", "building", "building_code", "kind", "title", "message", "amount", "status",
                  "submitted_by_name", "owner_comment", "reviewed_by_name", "reviewed_at", "created_at"]
        read_only_fields = ["status", "owner_comment", "reviewed_at"]
        extra_kwargs = {"amount": {"min_value": Decimal("0.01")}, "title": {"min_length": 5}}


class RespondReviewSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=[c for c in ReviewRequest.Status.choices if c[0] != "PENDING"])
    owner_comment = serializers.CharField(required=False, allow_blank=True)
