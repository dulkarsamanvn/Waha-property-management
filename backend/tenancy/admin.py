from django.contrib import admin

from .models import Agreement, Payment, RentCharge, Tenant


@admin.register(Tenant)
class TenantAdmin(admin.ModelAdmin):
    list_display = ("full_name", "phone", "email", "nationality")
    search_fields = ("full_name", "phone", "email")


@admin.register(Agreement)
class AgreementAdmin(admin.ModelAdmin):
    list_display = ("id", "tenant", "room", "start_date", "end_date", "rent_amount", "frequency", "status")
    list_filter = ("status", "frequency", "room__building")
    search_fields = ("tenant__full_name", "room__number")
    raw_id_fields = ("tenant", "room", "renewed_from")
    list_select_related = ("tenant", "room__building")


@admin.register(RentCharge)
class RentChargeAdmin(admin.ModelAdmin):
    list_display = ("agreement", "due_date", "amount")
    raw_id_fields = ("agreement",)


@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    list_display = ("agreement", "amount", "paid_on", "method", "recorded_by")
    list_filter = ("method",)
    raw_id_fields = ("agreement",)
