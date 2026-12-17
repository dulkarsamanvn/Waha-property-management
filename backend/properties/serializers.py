from rest_framework import serializers

from .models import Building


class BuildingSerializer(serializers.ModelSerializer):
    manager_name = serializers.SerializerMethodField()

    class Meta:
        model = Building
        fields = ["id", "code", "name", "area", "floors", "manager", "manager_name"]

    def get_manager_name(self, b):
        return b.manager.get_full_name() if b.manager else None
