from django.contrib.auth import authenticate
from django.core.cache import cache
from rest_framework.test import APIClient, APITestCase

from accounts.models import User
from audit.models import AuditLog

OLD = "Original@Pass26"
NEW = "Brand@NewPass26"


class ChangePasswordTests(APITestCase):
    def setUp(self):
        cache.clear()  # reset the rate limiters
        self.user = User.objects.create_user("m@t.io", "m@t.io", OLD, role="MANAGER", first_name="Mia", last_name="M")

    def signed_in(self):
        client = APIClient()
        res = client.post("/api/auth/login/", {"email": "m@t.io", "password": OLD}, format="json")
        self.assertEqual(res.status_code, 200)
        return client

    def test_change_password_keeps_this_session_and_ends_the_others(self):
        here, elsewhere = self.signed_in(), self.signed_in()
        res = here.post("/api/me/password/", {"current_password": OLD, "new_password": NEW}, format="json")
        self.assertEqual(res.status_code, 204, getattr(res, "data", None))
        self.assertIsNone(authenticate(username="m@t.io", password=OLD))
        self.assertEqual(authenticate(username="m@t.io", password=NEW), self.user)
        self.assertEqual(here.get("/api/me/").status_code, 200)                  # new cookies issued
        self.assertEqual(here.post("/api/auth/refresh/").status_code, 204)
        self.assertEqual(elsewhere.post("/api/auth/refresh/").status_code, 401)  # other session cannot renew
        self.assertTrue(AuditLog.objects.filter(action="PASSWORD_CHANGED", user=self.user).exists())

    def test_wrong_current_password_and_weak_new_password_are_refused(self):
        client = self.signed_in()
        res = client.post("/api/me/password/", {"current_password": "wrong", "new_password": NEW}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("current_password", res.data)
        res = client.post("/api/me/password/", {"current_password": OLD, "new_password": "12345678"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("new_password", res.data)
        res = client.post("/api/me/password/", {"current_password": OLD, "new_password": OLD}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(authenticate(username="m@t.io", password=OLD), self.user)   # unchanged

    def test_requires_sign_in(self):
        self.assertEqual(APIClient().post("/api/me/password/", {"current_password": OLD, "new_password": NEW},
                                          format="json").status_code, 401)
