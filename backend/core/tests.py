"""
Authentication (JWT in httpOnly cookies + CSRF) and building-level access control (Scenario 5).
Run: python manage.py test core
"""

from django.conf import settings
from django.core.cache import cache
from django.test import SimpleTestCase
from rest_framework.test import APIClient, APITestCase

from accounts.models import User
from audit.models import AuditLog
from core.metrics import health_score
from properties.models import Building

PASSWORD = "Test@12345"
ACCESS = settings.JWT_ACCESS_COOKIE["key"]
REFRESH = settings.JWT_REFRESH_COOKIE["key"]


class AccessControlTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        def user(email, role):
            return User.objects.create_user(username=email, email=email, password=PASSWORD, role=role,
                                            first_name=email.split("@")[0])

        cls.owner = user("owner@test.io", User.Role.OWNER)
        cls.mgr_a = user("a@test.io", User.Role.MANAGER)
        cls.mgr_b = user("b@test.io", User.Role.MANAGER)
        cls.bld_a = Building.objects.create(code="T-01", name="Alpha", area="X", manager=cls.mgr_a)
        cls.bld_b = Building.objects.create(code="T-02", name="Beta", area="Y", manager=cls.mgr_b)

    def setUp(self):
        cache.clear()  # reset the login rate limiter between tests

    def login(self, email):
        res = self.client.post("/api/auth/login/", {"email": email, "password": PASSWORD}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        return res

    # ---- authentication ------------------------------------------------------
    def test_login_sets_both_tokens_as_httponly_cookies(self):
        res = self.login("A@Test.io")  # email is case-insensitive
        self.assertEqual(res.data["user"]["role"], "MANAGER")
        self.assertNotIn("access", res.data)  # tokens are never in the body → JS can't read them
        self.assertNotIn("refresh", res.data)
        self.assertTrue(res.cookies[ACCESS]["httponly"])
        self.assertTrue(res.cookies[REFRESH]["httponly"])
        self.assertEqual(res.cookies[REFRESH]["path"], "/api/auth/")  # refresh only goes to auth endpoints

    def test_wrong_password_is_rejected(self):
        res = self.client.post("/api/auth/login/", {"email": "a@test.io", "password": "nope"}, format="json")
        self.assertEqual(res.status_code, 401)

    def test_refresh_rotates_cookies(self):
        old = self.login("a@test.io").cookies[REFRESH].value
        res = self.client.post("/api/auth/refresh/")
        self.assertEqual(res.status_code, 204)
        self.assertNotEqual(res.cookies[REFRESH].value, old)  # rotated
        self.assertEqual(self.client.get("/api/me/").status_code, 200)

        # the old refresh token was blacklisted: replaying it fails
        self.client.cookies[REFRESH] = old
        self.assertEqual(self.client.post("/api/auth/refresh/").status_code, 401)

    def test_refresh_without_cookie_is_rejected(self):
        self.assertEqual(self.client.post("/api/auth/refresh/").status_code, 401)

    def test_logout_clears_cookies_and_blacklists_refresh(self):
        refresh = self.login("a@test.io").cookies[REFRESH].value
        self.assertEqual(self.client.post("/api/auth/logout/").status_code, 204)
        self.assertEqual(self.client.get("/api/me/").status_code, 401)
        self.client.cookies[REFRESH] = refresh  # even if someone kept a copy...
        self.assertEqual(self.client.post("/api/auth/refresh/").status_code, 401)

    def test_api_requires_authentication(self):
        self.assertEqual(self.client.get("/api/buildings/").status_code, 401)
        self.assertEqual(self.client.get("/api/me/").status_code, 401)

    def test_invalid_access_cookie_is_rejected(self):
        self.client.cookies[ACCESS] = "not-a-real-token"
        self.assertEqual(self.client.get("/api/me/").status_code, 401)

    def test_writes_require_csrf_token(self):
        client = APIClient(enforce_csrf_checks=True)  # behave like a real browser
        creds = {"email": "owner@test.io", "password": PASSWORD}
        self.assertEqual(client.post("/api/auth/login/", creds, format="json").status_code, 403)

        client.get("/api/auth/csrf/")
        token = client.cookies["csrftoken"].value
        res = client.post("/api/auth/login/", creds, format="json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(res.status_code, 200)

        url = f"/api/assignments/{self.bld_a.id}/"
        body = {"manager": self.mgr_b.id}
        self.assertEqual(client.patch(url, body, format="json").status_code, 403)  # no CSRF header
        token = client.cookies["csrftoken"].value  # rotated at login
        self.assertEqual(client.patch(url, body, format="json", HTTP_X_CSRFTOKEN=token).status_code, 200)

    # ---- building scoping ----------------------------------------------------
    def test_me_lists_only_assigned_buildings(self):
        self.login("a@test.io")
        res = self.client.get("/api/me/")
        self.assertEqual([b["code"] for b in res.data["buildings"]], ["T-01"])

    def test_manager_sees_only_own_buildings(self):
        self.login("a@test.io")
        res = self.client.get("/api/buildings/")
        self.assertEqual([b["code"] for b in res.data], ["T-01"])

    def test_manager_gets_403_on_other_managers_building(self):
        self.login("a@test.io")
        self.assertEqual(self.client.get(f"/api/buildings/{self.bld_a.id}/").status_code, 200)
        res = self.client.get(f"/api/buildings/{self.bld_b.id}/")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data["detail"], "You do not have access to this building.")

    def test_owner_sees_every_building(self):
        self.login("owner@test.io")
        self.assertEqual(len(self.client.get("/api/buildings/").data), 2)
        self.assertEqual(self.client.get(f"/api/buildings/{self.bld_b.id}/").status_code, 200)

    # ---- assignments (owner only) ----------------------------------------------
    def test_manager_cannot_change_assignments(self):
        self.login("a@test.io")
        self.assertEqual(self.client.get("/api/assignments/").status_code, 403)
        res = self.client.patch(f"/api/assignments/{self.bld_b.id}/", {"manager": self.mgr_a.id}, format="json")
        self.assertEqual(res.status_code, 403)

    def test_owner_reassigns_building_and_access_follows(self):
        self.login("owner@test.io")
        res = self.client.patch(f"/api/assignments/{self.bld_b.id}/", {"manager": self.mgr_a.id}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(AuditLog.objects.filter(action="BUILDING_REASSIGNED", entity_id=str(self.bld_b.id)).exists())

        self.login("a@test.io")
        self.assertEqual(self.client.get(f"/api/buildings/{self.bld_b.id}/").status_code, 200)
        self.login("b@test.io")
        self.assertEqual(self.client.get(f"/api/buildings/{self.bld_b.id}/").status_code, 403)

    def test_cannot_assign_building_to_owner(self):
        self.login("owner@test.io")
        res = self.client.patch(f"/api/assignments/{self.bld_a.id}/", {"manager": self.owner.id}, format="json")
        self.assertEqual(res.status_code, 400)


class HealthScoreTests(SimpleTestCase):
    """The score must separate a sound building from one with arrears or empty rooms."""

    def test_full_marks_at_targets(self):
        self.assertEqual(health_score(0.95, 1.0, 0.0), 100)
        self.assertEqual(health_score(1.0, 1.0, 0.0), 100)  # capped above target

    def test_zero_at_floors(self):
        self.assertEqual(health_score(0.50, 0.70, 1.0), 0)
        self.assertEqual(health_score(0.30, 0.40, 2.0), 0)  # clamped below floor

    def test_bands_match_demo_buildings(self):
        healthy = health_score(0.89, 0.977, 0.08)        # WR-01-like
        arrears = health_score(0.936, 0.819, 0.08)       # WR-04: full but 82% collected
        empty = health_score(0.62, 0.964, 0.08)          # WR-07: 62% occupied
        self.assertGreaterEqual(healthy, 80)             # green
        self.assertTrue(60 <= arrears < 80, arrears)     # amber
        self.assertLess(empty, 60)                       # red
