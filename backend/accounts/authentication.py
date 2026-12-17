from django.conf import settings
from rest_framework import exceptions
from rest_framework.authentication import CSRFCheck
from rest_framework_simplejwt.authentication import JWTAuthentication


class CookieJWTAuthentication(JWTAuthentication):
    """
    Reads the access JWT from the httpOnly `access_token` cookie instead of the
    Authorization header.

    Because the browser sends cookies automatically, a malicious site could make the
    user's browser send a request. So every unsafe request (POST/PUT/PATCH/DELETE)
    must also carry the CSRF token in the X-CSRFToken header, which only our own
    frontend can read.
    """

    def authenticate(self, request):
        raw_token = request.COOKIES.get(settings.JWT_ACCESS_COOKIE["key"])
        if not raw_token:
            return None  # not logged in → IsAuthenticated returns 401

        validated_token = self.get_validated_token(raw_token)  # bad/expired → 401
        user = self.get_user(validated_token)                  # deleted/inactive → 401
        enforce_csrf(request)                                   # unsafe method without CSRF → 403
        return user, validated_token

    def authenticate_header(self, request):
        # Any value here makes DRF answer 401 (please sign in) instead of 403 (no access)
        return 'Bearer realm="api"'


def enforce_csrf(request):
    """Same check Django runs for forms; safe methods (GET/HEAD/OPTIONS) pass automatically."""
    check = CSRFCheck(lambda req: None)
    check.process_request(request)
    reason = check.process_view(request, None, (), {})
    if reason:
        raise exceptions.PermissionDenied(f"CSRF failed: {reason}")
