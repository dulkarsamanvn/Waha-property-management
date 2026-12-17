from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    class Role(models.TextChoices):
        OWNER = "OWNER", "Owner"
        MANAGER = "MANAGER", "Manager"

    role = models.CharField(max_length=10, choices=Role.choices, default=Role.MANAGER)

    @property
    def is_owner(self):
        return self.role == self.Role.OWNER

    def __str__(self):
        return f"{self.get_full_name() or self.username} ({self.role})"
