from django.contrib import admin

from .models import Building, Room


@admin.register(Building)
class BuildingAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "area", "floors", "manager")
    list_select_related = ("manager",)


@admin.register(Room)
class RoomAdmin(admin.ModelAdmin):
    list_display = ("__str__", "floor", "room_type", "monthly_rent", "status")
    list_filter = ("building", "status", "room_type")
    search_fields = ("number",)
    list_select_related = ("building",)
