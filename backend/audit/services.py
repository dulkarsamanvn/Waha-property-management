from .models import AuditLog


def log_action(user, action, entity, entity_id, building=None, **details):
    """Write one activity-log row. Call inside the same transaction as the change it records."""
    return AuditLog.objects.create(
        user=user,
        action=action,
        entity=entity,
        entity_id=str(entity_id),
        building=building,
        details=details,
    )
