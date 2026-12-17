from rest_framework.permissions import BasePermission


class IsOwner(BasePermission):
    """Only the business owner (portfolio-wide endpoints such as assignments)."""

    message = "Only the owner can do this."

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.is_owner)


class IsManager(BasePermission):
    message = "Only property managers can do this."

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and not request.user.is_owner)
