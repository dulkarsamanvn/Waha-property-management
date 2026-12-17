"""
Workflow tests: onboarding (Scenario 2), payments (Scenario 3), maintenance (Scenario 4),
renewal, checkout and double-booking protection. Each checks that the figures the
dashboard shows are recalculated from the records.
Run: python manage.py test
"""

from datetime import timedelta
from decimal import Decimal

from rest_framework.test import APITestCase

from accounts.models import User
from audit.models import AuditLog
from core.dates import today
from operations.models import Expense
from properties.models import Building, Room
from tenancy.models import Agreement, Payment, RentCharge


class WorkflowTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user("o@t.io", "o@t.io", "x", role="OWNER")
        cls.mgr = User.objects.create_user("m@t.io", "m@t.io", "x", role="MANAGER")
        cls.other = User.objects.create_user("n@t.io", "n@t.io", "x", role="MANAGER")
        cls.bld = Building.objects.create(code="T-01", name="Alpha", area="X", manager=cls.mgr)
        cls.other_bld = Building.objects.create(code="T-02", name="Beta", area="Y", manager=cls.other)
        cls.room = Room.objects.create(building=cls.bld, number="0101", floor=1, room_type="STUDIO",
                                       monthly_rent=Decimal("3000"))
        cls.room2 = Room.objects.create(building=cls.bld, number="0102", floor=1, room_type="1BR",
                                        monthly_rent=Decimal("5000"))
        cls.foreign_room = Room.objects.create(building=cls.other_bld, number="0101", floor=1, room_type="STUDIO",
                                               monthly_rent=Decimal("3000"))

    def setUp(self):
        self.client.force_authenticate(self.mgr)

    def onboard(self, room, start=None, pay=Decimal("3000"), **agreement):
        start = start or today()
        body = {
            "room": room.id,
            "tenant": {"full_name": "Test Tenant", "phone": "+971500000001", "email": "t@example.com",
                       "id_number": "784-1990-1234567-1", "nationality": "India"},
            "agreement": {"start_date": str(start), "end_date": str(start + timedelta(days=364)),
                          "frequency": "MONTHLY", "deposit": "3000", **agreement},
        }
        if pay:
            body["payment"] = {"amount": str(pay), "method": "CASH", "paid_on": str(today())}
        return self.client.post("/api/onboarding/", body, format="json")

    def building(self):
        return self.client.get(f"/api/buildings/{self.bld.id}/").data

    # ---- Scenario 2 ---------------------------------------------------------------
    def test_onboarding_creates_everything_and_updates_figures(self):
        before = self.building()
        res = self.onboard(self.room)
        self.assertEqual(res.status_code, 201, res.data)

        self.room.refresh_from_db()
        self.assertEqual(self.room.status, "OCCUPIED")
        ag = Agreement.objects.get(pk=res.data["id"])
        self.assertEqual(ag.charges.count(), 12)             # monthly schedule for the term
        self.assertEqual(Payment.objects.filter(agreement=ag).count(), 1)
        self.assertEqual(res.data["balance"], Decimal("0"))  # first month paid

        after = self.building()
        self.assertEqual(after["occupied_rooms"], before["occupied_rooms"] + 1)
        self.assertEqual(after["occupancy_rate"], 50.0)
        self.assertEqual(after["expected_monthly_income"], before["expected_monthly_income"] + 3000)
        self.assertEqual(after["collected_this_month"], before["collected_this_month"] + 3000)

    def test_cannot_double_book_a_room(self):
        self.assertEqual(self.onboard(self.room).status_code, 201)
        res = self.onboard(self.room)
        self.assertEqual(res.status_code, 400)
        self.assertIn("room", res.data)
        self.assertEqual(Agreement.objects.filter(room=self.room, status="ACTIVE").count(), 1)

    def test_onboarding_is_all_or_nothing(self):
        res = self.onboard(self.room, pay=Decimal("999999"))  # payment larger than the whole term → rejected
        self.assertEqual(res.status_code, 400)
        self.room.refresh_from_db()
        self.assertEqual(self.room.status, "AVAILABLE")      # nothing was saved
        self.assertFalse(Agreement.objects.filter(room=self.room).exists())

    def test_onboarding_validates_dates(self):
        res = self.onboard(self.room, end_date=str(today() - timedelta(days=1)))
        self.assertEqual(res.status_code, 400)
        self.assertIn("end_date", res.data)

    def test_cannot_onboard_into_another_managers_building(self):
        self.assertEqual(self.onboard(self.foreign_room).status_code, 403)

    # ---- Scenario 3 ---------------------------------------------------------------
    def test_payment_reduces_balance_and_outstanding(self):
        # started 3 months ago, nothing paid after the first month → 2-3 months overdue
        ag_id = self.onboard(self.room, start=today() - timedelta(days=75)).data["id"]
        overdue = self.client.get("/api/payments/overdue/").data
        row = next(r for r in overdue["results"] if r["id"] == ag_id)
        self.assertGreater(row["balance"], 0)
        self.assertGreater(row["days_overdue"], 0)
        before = self.building()["outstanding"]

        res = self.client.post("/api/payments/", {"agreement": ag_id, "amount": str(row["balance"]),
                                                  "paid_on": str(today()), "method": "BANK_TRANSFER"}, format="json")
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data["new_balance"], 0)
        self.assertEqual(self.building()["outstanding"], before - row["balance"])

        self.client.force_authenticate(self.owner)  # owner dashboard reflects it too
        dash = self.client.get("/api/dashboard/").data
        self.assertEqual(dash["kpis"]["outstanding"], 0)

    def test_payment_validation(self):
        ag_id = self.onboard(self.room).data["id"]
        bad = {"agreement": ag_id, "amount": "-5", "paid_on": str(today()), "method": "CASH"}
        self.assertEqual(self.client.post("/api/payments/", bad, format="json").status_code, 400)
        future = {**bad, "amount": "100", "paid_on": str(today() + timedelta(days=3))}
        self.assertEqual(self.client.post("/api/payments/", future, format="json").status_code, 400)

    # ---- Scenario 4 ---------------------------------------------------------------
    def test_maintenance_blocks_room_then_restores_and_records_expense(self):
        res = self.client.post("/api/maintenance/", {
            "room": self.room2.id, "description": "AC not cooling", "priority": "HIGH",
            "assignee": "CoolAir", "estimated_cost": "900", "blocks_room": True}, format="json")
        self.assertEqual(res.status_code, 201, res.data)
        self.room2.refresh_from_db()
        self.assertEqual(self.room2.status, "MAINTENANCE")
        self.assertEqual(self.building()["maintenance_rooms"], 1)
        expenses_before = self.building()["expenses_this_month"]

        mid = res.data["id"]
        self.assertEqual(self.client.post(f"/api/maintenance/{mid}/start/", {}, format="json").status_code, 200)
        res = self.client.post(f"/api/maintenance/{mid}/complete/", {"actual_cost": "850"}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data["status"], "DONE")

        self.room2.refresh_from_db()
        self.assertEqual(self.room2.status, "AVAILABLE")      # back to its previous status
        self.assertTrue(Expense.objects.filter(maintenance_request_id=mid, amount=Decimal("850")).exists())
        self.assertEqual(self.building()["expenses_this_month"], expenses_before + 850)

    def test_cannot_onboard_room_under_maintenance(self):
        self.client.post("/api/maintenance/", {"room": self.room.id, "description": "Repaint walls",
                                               "priority": "LOW", "blocks_room": True}, format="json")
        self.assertEqual(self.onboard(self.room).status_code, 400)

    # ---- lifecycle ----------------------------------------------------------------
    def test_renewal_links_agreements_and_keeps_room_occupied(self):
        ag_id = self.onboard(self.room).data["id"]
        old_end = Agreement.objects.get(pk=ag_id).end_date
        res = self.client.post(f"/api/agreements/{ag_id}/renew/",
                               {"end_date": str(old_end + timedelta(days=365)), "rent_amount": "3150"}, format="json")
        self.assertEqual(res.status_code, 201, res.data)
        new = Agreement.objects.get(pk=res.data["id"])
        self.assertEqual(new.renewed_from_id, ag_id)
        self.assertEqual(new.start_date, old_end + timedelta(days=1))
        self.assertEqual(Agreement.objects.get(pk=ag_id).status, "ENDED")
        self.assertEqual(Agreement.objects.filter(room=self.room, status="ACTIVE").count(), 1)

    def test_checkout_frees_room_and_removes_future_charges(self):
        ag_id = self.onboard(self.room).data["id"]
        res = self.client.post(f"/api/agreements/{ag_id}/checkout/", {"checkout_date": str(today() + timedelta(days=1))},
                               format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.room.refresh_from_db()
        self.assertEqual(self.room.status, "AVAILABLE")
        self.assertFalse(RentCharge.objects.filter(agreement_id=ag_id, due_date__gt=today() + timedelta(days=1)).exists())
        self.assertEqual(res.data["deposit_refund"], Decimal("3000"))  # nothing owed → full deposit back

    # ---- bulk reminders -----------------------------------------------------------
    def test_bulk_reminders_skip_paid_up_and_log_each(self):
        owing = self.onboard(self.room, start=today() - timedelta(days=75)).data["id"]
        paid_up = self.onboard(self.room2, pay=Decimal("5000")).data["id"]
        res = self.client.post("/api/agreements/remind-bulk/", {"agreements": [owing, paid_up]}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual([r["agreement"] for r in res.data["sent"]], [owing])
        self.assertTrue(res.data["sent"][0]["whatsapp_url"].startswith("https://wa.me/971500000001?text="))
        self.assertEqual([r["agreement"] for r in res.data["skipped"]], [paid_up])
        self.assertEqual(AuditLog.objects.filter(action="REMINDER_SENT", entity_id=str(owing)).count(), 1)

    def test_bulk_reminders_refuse_other_buildings_and_log_nothing(self):
        mine = self.onboard(self.room, start=today() - timedelta(days=75)).data["id"]
        self.client.force_authenticate(self.owner)
        foreign = self.onboard(self.foreign_room, start=today() - timedelta(days=75)).data["id"]
        self.client.force_authenticate(self.mgr)
        res = self.client.post("/api/agreements/remind-bulk/", {"agreements": [mine, foreign]}, format="json")
        self.assertEqual(res.status_code, 403)
        self.assertFalse(AuditLog.objects.filter(action="REMINDER_SENT").exists())
        self.assertEqual(self.client.post("/api/agreements/remind-bulk/", {"agreements": []}, format="json").status_code, 400)
