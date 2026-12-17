"""Owner administration: adding buildings (with generated rooms) and managers."""

from decimal import Decimal

from django.contrib.auth import authenticate
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken
from rest_framework_simplejwt.tokens import RefreshToken

from accounts.models import User
from audit.models import AuditLog
from properties.models import Building, Room

LAYOUT = {
    "code": "wr-10", "name": "Waha Test Tower", "area": "Al Barsha", "floors": 3,
    "studios_per_floor": 2, "one_br_per_floor": 1, "two_br_per_floor": 0,
    "studio_rent": "3500", "one_br_rent": "5000",
}


class OwnerAdminTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user("o@t.io", "o@t.io", "x", role="OWNER")
        cls.mgr = User.objects.create_user("m@t.io", "m@t.io", "x", role="MANAGER", first_name="Mia", last_name="M")
        cls.bld = Building.objects.create(code="T-01", name="Alpha", area="X", manager=cls.mgr)

    def setUp(self):
        self.client.force_authenticate(self.owner)

    # ---- buildings ------------------------------------------------------------------
    def test_owner_creates_building_with_rooms(self):
        res = self.client.post("/api/buildings/", {**LAYOUT, "manager": self.mgr.id}, format="json")
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data["code"], "WR-10")          # normalised to upper case
        self.assertEqual(res.data["total_rooms"], 9)         # 3 floors x 3 rooms
        b = Building.objects.get(code="WR-10")
        self.assertEqual(b.manager, self.mgr)
        numbers = list(b.rooms.order_by("number").values_list("number", flat=True))
        self.assertEqual(numbers[:3], ["0101", "0102", "0103"])
        self.assertEqual(numbers[-1], "0303")
        self.assertEqual(b.rooms.filter(room_type="STUDIO").count(), 6)
        self.assertEqual(b.rooms.get(number="0103").monthly_rent, Decimal("5000"))
        self.assertFalse(b.rooms.exclude(status=Room.Status.AVAILABLE).exists())
        self.assertTrue(AuditLog.objects.filter(action="BUILDING_CREATED", entity_id=str(b.id)).exists())
        # the assigned manager now sees it
        self.client.force_authenticate(self.mgr)
        self.assertEqual(self.client.get(f"/api/buildings/{b.id}/").status_code, 200)

    def test_building_validation(self):
        self.assertEqual(self.client.post("/api/buildings/", {**LAYOUT, "code": "T-01"}, format="json").status_code, 400)
        res = self.client.post("/api/buildings/", {**LAYOUT, "one_br_rent": None}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("one_br_rent", res.data)
        res = self.client.post("/api/buildings/", {**LAYOUT, "studios_per_floor": 0, "one_br_per_floor": 0}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertFalse(Building.objects.filter(code="WR-10").exists())

    def test_manager_cannot_create_building(self):
        self.client.force_authenticate(self.mgr)
        self.assertEqual(self.client.post("/api/buildings/", LAYOUT, format="json").status_code, 403)
        self.assertFalse(Building.objects.filter(code="WR-10").exists())

    # ---- managers -------------------------------------------------------------------
    def test_owner_creates_manager_and_assigns_buildings(self):
        res = self.client.post("/api/managers/", {
            "first_name": "Noor", "last_name": "Ali", "email": "Noor.Ali@Waha.demo",
            "password": "Strong@Pass2026", "buildings": [self.bld.id],
        }, format="json")
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data["email"], "noor.ali@waha.demo")
        new = User.objects.get(email="noor.ali@waha.demo")
        self.assertEqual(new.role, "MANAGER")
        self.bld.refresh_from_db()
        self.assertEqual(self.bld.manager, new)              # moved from Mia to Noor
        self.assertEqual(authenticate(username="noor.ali@waha.demo", password="Strong@Pass2026"), new)
        self.assertTrue(AuditLog.objects.filter(action="MANAGER_CREATED", entity_id=str(new.id)).exists())
        self.assertTrue(AuditLog.objects.filter(action="BUILDING_REASSIGNED", entity_id=str(self.bld.id)).exists())

    def test_manager_validation_and_permissions(self):
        base = {"first_name": "Noor", "last_name": "Ali", "email": "noor@waha.demo", "password": "Strong@Pass2026"}
        self.assertEqual(self.client.post("/api/managers/", {**base, "email": "M@T.IO"}, format="json").status_code, 400)
        res = self.client.post("/api/managers/", {**base, "password": "12345678"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("password", res.data)
        self.client.force_authenticate(self.mgr)
        self.assertEqual(self.client.post("/api/managers/", base, format="json").status_code, 403)
        self.assertFalse(User.objects.filter(email="noor@waha.demo").exists())


class EditDeactivateTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user("o@t.io", "o@t.io", "x", role="OWNER")
        cls.mgr = User.objects.create_user("m@t.io", "m@t.io", "Strong@Pass2026", role="MANAGER", first_name="Mia", last_name="M")
        cls.mgr2 = User.objects.create_user("k@t.io", "k@t.io", "x", role="MANAGER", first_name="Kai", last_name="K")
        cls.bld = Building.objects.create(code="T-01", name="Alpha", area="X", manager=cls.mgr)
        cls.other = Building.objects.create(code="T-02", name="Beta", area="Y", manager=cls.mgr2)

    def setUp(self):
        self.client.force_authenticate(self.owner)

    def make_empty_building(self):
        res = self.client.post("/api/buildings/", {**LAYOUT, "manager": self.mgr.id}, format="json")
        return Building.objects.get(pk=res.data["id"])

    # ---- buildings ------------------------------------------------------------------
    def test_edit_building(self):
        res = self.client.patch(f"/api/buildings/{self.bld.id}/", {"name": "Alpha Tower", "code": "t-11"}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.bld.refresh_from_db()
        self.assertEqual((self.bld.name, self.bld.code), ("Alpha Tower", "T-11"))
        self.assertEqual(self.client.patch(f"/api/buildings/{self.bld.id}/", {"code": "T-02"}, format="json").status_code, 400)
        self.client.force_authenticate(self.mgr)
        self.assertEqual(self.client.patch(f"/api/buildings/{self.bld.id}/", {"name": "Hacked"}, format="json").status_code, 403)

    def test_cannot_deactivate_building_with_tenants(self):
        from tenancy.models import Agreement, Tenant
        room = Room.objects.create(building=self.bld, number="0101", floor=1, room_type="STUDIO",
                                   monthly_rent=Decimal("3000"), status="OCCUPIED")
        tenant = Tenant.objects.create(full_name="T One", phone="+971500000009", id_number="784-1")
        Agreement.objects.create(tenant=tenant, room=room, start_date="2026-01-01", end_date="2026-12-31",
                                 rent_amount=Decimal("3000"), frequency="MONTHLY", deposit=Decimal("0"))
        res = self.client.post(f"/api/buildings/{self.bld.id}/deactivate/")
        self.assertEqual(res.status_code, 400)
        self.assertIn("active agreement", str(res.data))
        self.bld.refresh_from_db()
        self.assertTrue(self.bld.is_active)

    def test_deactivate_and_reactivate_empty_building(self):
        b = self.make_empty_building()
        self.assertEqual(self.client.post(f"/api/buildings/{b.id}/deactivate/").status_code, 200)
        b.refresh_from_db()
        self.assertFalse(b.is_active)
        self.assertIsNone(b.manager)                                       # unassigned
        self.assertNotIn(b.id, [x["id"] for x in self.client.get("/api/buildings/").data])
        self.assertIn(b.id, [x["id"] for x in self.client.get("/api/buildings/?status=inactive").data])
        self.assertNotIn(b.code, [x["code"] for x in self.client.get("/api/dashboard/").data["buildings"]])
        self.assertEqual(self.client.get(f"/api/rooms/?building={b.id}").data["count"], 0)
        res = self.client.get(f"/api/buildings/{b.id}/")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data["detail"], "This building is deactivated.")
        expense = {"building": b.id, "category": "OTHER", "amount": "10", "date": "2026-12-01", "description": "test"}
        self.assertEqual(self.client.post("/api/expenses/", expense, format="json").status_code, 400)  # not an active building
        self.client.force_authenticate(self.mgr)
        self.assertEqual(self.client.get("/api/buildings/?status=inactive").status_code, 403)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.post(f"/api/buildings/{b.id}/activate/").status_code, 200)
        self.assertIn(b.id, [x["id"] for x in self.client.get("/api/buildings/").data])

    # ---- managers -------------------------------------------------------------------
    def test_edit_manager_and_reset_password(self):
        refresh = RefreshToken.for_user(self.mgr)
        res = self.client.patch(f"/api/managers/{self.mgr.id}/", {"first_name": "Maya", "email": "Maya@T.io",
                                                                  "password": "New@Secret2026"}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.mgr.refresh_from_db()
        self.assertEqual((self.mgr.first_name, self.mgr.email, self.mgr.username), ("Maya", "maya@t.io", "maya@t.io"))
        self.assertEqual(authenticate(username="maya@t.io", password="New@Secret2026"), self.mgr)
        self.assertTrue(BlacklistedToken.objects.filter(token__jti=refresh["jti"]).exists())   # old sessions ended
        self.assertEqual(self.client.patch(f"/api/managers/{self.mgr.id}/", {"email": "k@t.io"}, format="json").status_code, 400)

    def test_deactivate_manager_hands_over_buildings_and_locks_out(self):
        refresh = RefreshToken.for_user(self.mgr)
        res = self.client.post(f"/api/managers/{self.mgr.id}/deactivate/", {"reassign_to": self.mgr2.id}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.mgr.refresh_from_db()
        self.bld.refresh_from_db()
        self.assertFalse(self.mgr.is_active)
        self.assertEqual(self.bld.manager, self.mgr2)
        self.assertIsNone(authenticate(username="m@t.io", password="Strong@Pass2026"))   # cannot sign in
        self.assertTrue(BlacklistedToken.objects.filter(token__jti=refresh["jti"]).exists())
        # a still-valid access token is refused at once
        anon = APIClient()
        anon.cookies["access_token"] = str(refresh.access_token)
        self.assertEqual(anon.get("/api/me/").status_code, 401)
        self.assertNotIn(self.mgr.id, [m["id"] for m in self.client.get("/api/managers/").data])
        self.assertIn(self.mgr.id, [m["id"] for m in self.client.get("/api/managers/?status=inactive").data])
        # back again
        self.assertEqual(self.client.post(f"/api/managers/{self.mgr.id}/activate/").status_code, 200)
        self.assertEqual(authenticate(username="m@t.io", password="Strong@Pass2026"), User.objects.get(pk=self.mgr.id))

    def test_deactivate_manager_leaving_buildings_unassigned(self):
        res = self.client.post(f"/api/managers/{self.mgr.id}/deactivate/", {"reassign_to": None}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.bld.refresh_from_db()
        self.assertIsNone(self.bld.manager)
        self.client.force_authenticate(self.mgr2)
        self.assertEqual(self.client.post(f"/api/managers/{self.mgr.id}/activate/").status_code, 403)   # owner only
