from django.contrib import admin

from .models import Expense, MaintenanceRequest, ReviewRequest


@admin.register(MaintenanceRequest)
class MaintenanceRequestAdmin(admin.ModelAdmin):
    list_display = ("id", "room", "priority", "status", "blocks_room", "actual_cost", "created_at")
    list_filter = ("status", "priority", "room__building")
    raw_id_fields = ("room",)
    list_select_related = ("room__building",)


@admin.register(Expense)
class ExpenseAdmin(admin.ModelAdmin):
    list_display = ("building", "category", "amount", "date", "description")
    list_filter = ("building", "category")
    raw_id_fields = ("maintenance_request",)




@admin.register(ReviewRequest)
class ReviewRequestAdmin(admin.ModelAdmin):
    list_display = ("building", "kind", "title", "amount", "status", "submitted_by", "created_at")
    list_filter = ("status", "kind", "building")
