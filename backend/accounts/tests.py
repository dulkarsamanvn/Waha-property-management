from django.contrib.auth import authenticate
from django.core import mail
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


class PasswordResetTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user("r@t.io", "r@t.io", OLD, role="MANAGER", first_name="Rania", last_name="R")

    def request_link(self, email="r@t.io"):
        res = self.client.post("/api/auth/password-reset/", {"email": email}, format="json")
        self.assertEqual(res.status_code, 200)
        return res

    def link_params(self):
        from urllib.parse import parse_qs, urlparse
        body = mail.outbox[-1].body
        url = next(line for line in body.splitlines() if "/reset-password?" in line).strip()
        q = parse_qs(urlparse(url).query)
        return {"uid": q["uid"][0], "token": q["token"][0]}

    def test_email_is_sent_with_html_logo_and_link(self):
        self.request_link("R@T.io")  # case-insensitive
        self.assertEqual(len(mail.outbox), 1)
        msg = mail.outbox[0]
        self.assertEqual(msg.to, ["r@t.io"])
        self.assertIn("Reset your Waha Residences password", msg.subject)
        html = msg.alternatives[0][0]
        self.assertIn('src="cid:waha-logo"', html)
        self.assertIn("Hi Rania", html)
        self.assertIn("&amp;token=", html)                         # escaped in HTML
        self.assertIn("&token=", msg.body)                         # raw in plain text
        self.assertTrue(any(getattr(a, "get", lambda k: None)("Content-ID") == "<waha-logo>" for a in msg.attachments))

    def test_unknown_or_inactive_email_gets_the_same_answer_and_no_mail(self):
        known = self.request_link().data
        mail.outbox.clear()
        self.assertEqual(self.request_link("nobody@t.io").data, known)
        self.user.is_active = False
        self.user.save()
        self.request_link()
        self.assertEqual(len(mail.outbox), 0)

    def test_link_resets_password_once_and_ends_sessions(self):
        session = APIClient()
        session.post("/api/auth/login/", {"email": "r@t.io", "password": OLD}, format="json")
        self.request_link()
        params = self.link_params()
        res = self.client.post("/api/auth/password-reset/confirm/", {**params, "new_password": NEW}, format="json")
        self.assertEqual(res.status_code, 204, getattr(res, "data", None))
        self.assertEqual(authenticate(username="r@t.io", password=NEW), self.user)
        self.assertEqual(session.post("/api/auth/refresh/").status_code, 401)   # signed out everywhere
        again = self.client.post("/api/auth/password-reset/confirm/", {**params, "new_password": "Another@Pass26"}, format="json")
        self.assertEqual(again.status_code, 400)                              # single use
        self.assertIn("invalid or has expired", str(again.data))

    def test_bad_token_and_weak_password_are_refused(self):
        self.request_link()
        params = self.link_params()
        res = self.client.post("/api/auth/password-reset/confirm/", {**params, "token": "nope", "new_password": NEW}, format="json")
        self.assertEqual(res.status_code, 400)
        res = self.client.post("/api/auth/password-reset/confirm/", {**params, "new_password": "password"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("new_password", res.data)
        self.assertEqual(authenticate(username="r@t.io", password=OLD), self.user)
