from django.conf import settings
from django.db import models


class Building(models.Model):
    code = models.CharField(max_length=10, unique=True)  # WR-01
    name = models.CharField(max_length=100)
    area = models.CharField(max_length=100)
    floors = models.PositiveSmallIntegerField(default=1)
    manager = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="buildings",
    )
    # deactivated buildings drop out of lists, the dashboard and current figures, and accept no writes
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ["code"]

    def __str__(self):
        return f"{self.code} {self.name}"


class Room(models.Model):
    class Status(models.TextChoices):
        AVAILABLE = "AVAILABLE", "Available"
        OCCUPIED = "OCCUPIED", "Occupied"
        RESERVED = "RESERVED", "Reserved"
        MAINTENANCE = "MAINTENANCE", "Maintenance"

    class RoomType(models.TextChoices):
        STUDIO = "STUDIO", "Studio"
        ONE_BR = "1BR", "1 Bedroom"
        TWO_BR = "2BR", "2 Bedroom"

    building = models.ForeignKey(Building, on_delete=models.CASCADE, related_name="rooms")
    number = models.CharField(max_length=10)  # "0412" = floor 4, unit 12
    floor = models.PositiveSmallIntegerField()
    room_type = models.CharField(max_length=10, choices=RoomType.choices)
    monthly_rent = models.DecimalField(max_digits=10, decimal_places=2)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.AVAILABLE)

    class Meta:
        ordering = ["building", "number"]
        constraints = [
            models.UniqueConstraint(fields=["building", "number"], name="uniq_room_number"),
            models.CheckConstraint(condition=models.Q(monthly_rent__gt=0), name="room_rent_positive"),
        ]
        indexes = [
            models.Index(fields=["building", "status"]),
            models.Index(fields=["building", "floor"]),
        ]

    def __str__(self):
        return f"{self.building.code}-{self.number}"


class BuildingAssignment(models.Model):
    """
    Who managed a building, and when. Every manager change closes the open period and opens a new one,
    so money and work can be credited to whoever was in charge on the day (see properties.history).
    manager is null for a period when the building was unassigned (owner only).
    """

    building = models.ForeignKey(Building, on_delete=models.CASCADE, related_name="assignments")
    manager = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT,
                                related_name="assignment_periods")
    started_at = models.DateTimeField()
    ended_at = models.DateTimeField(null=True, blank=True)
    assigned_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                    related_name="+")

    class Meta:
        ordering = ["-started_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["building"], condition=models.Q(ended_at__isnull=True),
                                    name="one_open_assignment_per_building"),
            models.CheckConstraint(condition=models.Q(ended_at__isnull=True) | models.Q(ended_at__gte=models.F("started_at")),
                                   name="assignment_ends_after_start"),
        ]
        indexes = [models.Index(fields=["manager", "started_at"]), models.Index(fields=["building", "started_at"])]

    def __str__(self):
        return f"{self.building.code}: {self.manager or 'Unassigned'} from {self.started_at:%Y-%m-%d}"
