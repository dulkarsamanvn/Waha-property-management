"""Set / clear the two JWT cookies. All cookie options live in settings.py."""

from django.conf import settings


def _set(response, cfg, value):
    response.set_cookie(
        cfg["key"],
        value,
        max_age=cfg["max_age"],
        path=cfg["path"],
        httponly=True,  # JavaScript cannot read the token
        secure=settings.JWT_COOKIE_SECURE,
        samesite=settings.JWT_COOKIE_SAMESITE,
    )


def set_auth_cookies(response, access: str, refresh: str | None = None):
    _set(response, settings.JWT_ACCESS_COOKIE, access)
    if refresh:
        _set(response, settings.JWT_REFRESH_COOKIE, refresh)


def clear_auth_cookies(response):
    for cfg in (settings.JWT_ACCESS_COOKIE, settings.JWT_REFRESH_COOKIE):
        response.delete_cookie(cfg["key"], path=cfg["path"], samesite=settings.JWT_COOKIE_SAMESITE)
