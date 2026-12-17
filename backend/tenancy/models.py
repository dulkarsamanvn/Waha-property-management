from django.conf import settings
from django.db import models
from django.db.models import Q

from properties.models import Room


class Tenant(models.Model):
    full_name = models.CharField(max_length=120, db_index=True)
    phone = models.CharField(max_length=20)
    email = models.EmailField(blank=True)
    id_number = models.CharField(max_length=30)  # synthetic only, never real IDs
    nationality = models.CharField(max_length=50, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["full_name"]

    def __str__(self):
        return self.full_name


class Agreement(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Active"
        ENDED = "ENDED", "Ended"

    class Frequency(models.TextChoices):
        MONTHLY = "MONTHLY", "Monthly"
        QUARTERLY = "QUARTERLY", "Quarterly"
        YEARLY = "YEARLY", "Yearly"

    # months covered by one rent period
    PERIOD_MONTHS = {Frequency.MONTHLY: 1, Frequency.QUARTERLY: 3, Frequency.YEARLY: 12}

    tenant = models.ForeignKey(Tenant, on_delete=models.PROTECT, related_name="agreements")
    room = models.ForeignKey(Room, on_delete=models.PROTECT, related_name="agreements")
    start_date = models.DateField()
    end_date = models.DateField(db_index=True)
    rent_amount = models.DecimalField(max_digits=10, decimal_places=2)  # per period
    frequency = models.CharField(max_length=10, choices=Frequency.choices)
    deposit = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.ACTIVE)
    renewed_from = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="renewals"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-start_date"]
        constraints = [
            # No double booking: PostgreSQL rejects a 2nd ACTIVE agreement on the same room
            models.UniqueConstraint(
                fields=["room"],
                condition=Q(status="ACTIVE"),
                name="one_active_agreement_per_room",
            ),
            models.CheckConstraint(condition=Q(end_date__gt=models.F("start_date")), name="agreement_dates_valid"),
            models.CheckConstraint(condition=Q(rent_amount__gt=0), name="agreement_rent_positive"),
        ]
        indexes = [models.Index(fields=["status", "end_date"])]

    @property
    def period_months(self):
        return self.PERIOD_MONTHS[self.frequency]

    def __str__(self):
        return f"#{self.pk} {self.tenant} @ {self.room}"


class RentCharge(models.Model):
    """What the tenant owes: one row per rent period."""

    agreement = models.ForeignKey(Agreement, on_delete=models.CASCADE, related_name="charges")
    due_date = models.DateField(db_index=True)
    amount = models.DecimalField(max_digits=10, decimal_places=2)

    class Meta:
        ordering = ["due_date"]
        indexes = [models.Index(fields=["agreement", "due_date"])]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="charge_amount_positive")]


class Payment(models.Model):
    class Method(models.TextChoices):
        CASH = "CASH", "Cash"
        BANK_TRANSFER = "BANK_TRANSFER", "Bank transfer"
        CHEQUE = "CHEQUE", "Cheque"
        CARD = "CARD", "Card"

    agreement = models.ForeignKey(Agreement, on_delete=models.PROTECT, related_name="payments")
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    paid_on = models.DateField(db_index=True)
    method = models.CharField(max_length=20, choices=Method.choices)
    reference = models.CharField(max_length=60, blank=True)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="payments")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-paid_on", "-id"]
        indexes = [models.Index(fields=["agreement", "paid_on"])]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="payment_amount_positive")]
