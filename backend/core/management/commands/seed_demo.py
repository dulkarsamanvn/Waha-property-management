"""
Build the demo dataset: 1 owner + 3 managers, 9 buildings, ~6,000 rooms,
~5,300 tenants/agreements with rent charges and payments, maintenance and expenses.

Planted problems for the demo:
  * WR-07 runs at ~62% occupancy (low occupancy)
  * WR-04 has ~20% of tenants overdue (high outstanding)
  * WR-02 has one large one-off expense this month
  * ~10% of agreements end within 60 days (expiring alerts)

Dates are relative to today, so the data always looks current. The random seed is
fixed, so the same day gives the same numbers.

Usage:  python manage.py seed_demo
"""

import random
import time
from datetime import date, datetime, time as dtime, timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import connection, transaction
from django.db.models import DecimalField, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone
from faker import Faker

from operations.models import Expense, MaintenanceRequest, ReviewRequest
from properties.models import Building, BuildingAssignment, Room
from tenancy.billing import add_months, charge_schedule
from tenancy.models import Agreement, Payment, RentCharge, Tenant

User = get_user_model()

PASSWORD = "Demo@2026"
BATCH = 1000

OWNER_EMAIL = "admin@gmail.com"
USERS = [
    # email, first, last, role
    (OWNER_EMAIL, "Omar", "Haddad", "OWNER"),
    ("manager.a@waha.demo", "Sara", "Khan", "MANAGER"),
    ("manager.b@waha.demo", "Ravi", "Menon", "MANAGER"),
    ("manager.c@waha.demo", "Layla", "Nasser", "MANAGER"),
]

# code, name, area, manager index (0=A, 1=B, 2=C)
BUILDINGS = [
    ("WR-01", "Waha Al Barsha", "Al Barsha", 0),
    ("WR-02", "Waha JVC", "Jumeirah Village Circle", 0),
    ("WR-03", "Waha Al Nahda", "Al Nahda", 0),
    ("WR-04", "Waha Deira", "Deira", 1),
    ("WR-05", "Waha Silicon Oasis", "Dubai Silicon Oasis", 1),
    ("WR-06", "Waha Al Qusais", "Al Qusais", 1),
    ("WR-07", "Waha International City", "International City", 2),
    ("WR-08", "Waha Discovery Gardens", "Discovery Gardens", 2),
    ("WR-09", "Waha Al Quoz", "Al Quoz", 2),
]

ROOM_TYPES = [  # type, weight, monthly rent range (AED)
    ("STUDIO", 30, (3000, 4000)),
    ("1BR", 45, (4500, 6000)),
    ("2BR", 25, (6500, 9000)),
]

NATIONALITIES = [
    "United Arab Emirates", "India", "Pakistan", "Philippines", "Egypt", "Jordan",
    "Lebanon", "United Kingdom", "Bangladesh", "Sri Lanka", "Nepal", "Syria", "Kenya",
]
METHODS = ["BANK_TRANSFER", "BANK_TRANSFER", "CHEQUE", "CARD", "CASH"]
ASSIGNEES = ["In-house: Ahmed", "In-house: Joseph", "CoolAir Services", "Prime Plumbing", "Spark Electrical"]
ISSUES = [
    ("AC not cooling", (300, 1500)),
    ("Water leak under kitchen sink", (200, 900)),
    ("Bathroom tiles cracked", (400, 2500)),
    ("Electrical socket not working", (150, 600)),
    ("Water heater replacement", (800, 2200)),
    ("Repaint after move-out", (1200, 3500)),
    ("Door lock broken", (150, 500)),
    ("Pest control treatment", (250, 700)),
    ("Window seal leaking", (300, 1200)),
]


def money(x) -> Decimal:
    return Decimal(x).quantize(Decimal("0.01"))


def aware(d: date, hour=10) -> datetime:
    return timezone.make_aware(datetime.combine(d, dtime(hour, 0)))


class Command(BaseCommand):
    help = "Wipe business data and build the demo dataset."

    def handle(self, *args, **opts):
        t0 = time.monotonic()
        random.seed(42)
        Faker.seed(42)
        self.fake = Faker(["en_US", "en_GB", "en_IN"])
        self.today = timezone.localdate()

        with transaction.atomic():
            self.wipe()
            owner, managers = self.create_users()
            buildings = self.create_buildings(managers)
            for b in buildings:
                self.populate_building(b)
            self.create_maintenance(buildings)
            self.create_expenses(buildings)
            self.create_review_requests(buildings)

        self.print_summary(time.monotonic() - t0)

    # ------------------------------------------------------------------ setup
    def wipe(self):
        tables = [
            "audit_auditlog", "operations_expense", "operations_maintenancerequest",
            "operations_reviewrequest", "tenancy_payment", "tenancy_rentcharge", "tenancy_agreement", "tenancy_tenant",
            "properties_buildingassignment", "properties_room", "properties_building",
        ]
        with connection.cursor() as cur:
            cur.execute(f"TRUNCATE {', '.join(tables)} RESTART IDENTITY CASCADE")
        User.objects.filter(Q(email__endswith="@waha.demo") | Q(email__iexact=OWNER_EMAIL)).delete()

    def create_users(self):
        users = []
        for email, first, last, role in USERS:
            u = User(username=email, email=email, first_name=first, last_name=last, role=role)
            u.set_password(PASSWORD)
            if role == "OWNER":
                u.is_staff = True  # owner can open /admin for data checks
                u.is_superuser = True
            users.append(u)
        User.objects.bulk_create(users)
        return users[0], users[1:]

    def create_buildings(self, managers):
        buildings = []
        for code, name, area, m in BUILDINGS:
            buildings.append(Building(code=code, name=name, area=area, manager=managers[m],
                                      floors=random.randint(15, 20)))
        buildings = Building.objects.bulk_create(buildings)
        # one open period per building, from before the first lease: all seeded payments credit the current manager
        since = timezone.make_aware(datetime.combine(self.today - timedelta(days=400), dtime.min))
        BuildingAssignment.objects.bulk_create([BuildingAssignment(building=b, manager=b.manager, started_at=since)
                                                for b in buildings])
        return buildings

    # --------------------------------------------------------------- building
    def populate_building(self, b: Building):
        today = self.today
        target = random.randint(600, 700)
        per_floor = -(-target // b.floors)  # ceil

        # 1. rooms ---------------------------------------------------------
        rooms = []
        for floor in range(1, b.floors + 1):
            for unit in range(1, per_floor + 1):
                if len(rooms) >= target:
                    break
                rtype, _, (lo, hi) = random.choices(ROOM_TYPES, weights=[t[1] for t in ROOM_TYPES])[0]
                rooms.append(Room(
                    building=b, number=f"{floor:02d}{unit:02d}", floor=floor, room_type=rtype,
                    monthly_rent=money(random.randrange(lo, hi + 1, 50)),
                ))

        # 2. decide status: occupied / reserved / available ----------------
        occ_rate = 0.62 if b.code == "WR-07" else random.uniform(0.85, 0.95)
        order = list(range(len(rooms)))
        random.shuffle(order)
        n_occ = round(len(rooms) * occ_rate)
        n_res = max(3, round(len(rooms) * 0.01))
        occupied_idx = set(order[:n_occ])
        for i in order[n_occ:n_occ + n_res]:
            rooms[i].status = Room.Status.RESERVED
        for i in occupied_idx:
            rooms[i].status = Room.Status.OCCUPIED
        rooms = Room.objects.bulk_create(rooms, batch_size=BATCH)
        occupied = [r for r in rooms if r.status == Room.Status.OCCUPIED]

        # 3. tenants + agreements -----------------------------------------
        tenants = [self.make_tenant() for _ in occupied]
        tenants = Tenant.objects.bulk_create(tenants, batch_size=BATCH)

        agreements = []
        for room, tenant in zip(occupied, tenants):
            # ~10% end within 60 days (12-month lease started 306..359 days ago)
            if random.random() < 0.10:
                start = today - timedelta(days=random.randint(306, 359))
            else:
                start = today - timedelta(days=random.randint(10, 300))
            end = add_months(start, 12) - timedelta(days=1)
            freq = random.choices(["MONTHLY", "QUARTERLY", "YEARLY"], weights=[80, 15, 5])[0]
            months = {"MONTHLY": 1, "QUARTERLY": 3, "YEARLY": 12}[freq]
            agreements.append(Agreement(
                tenant=tenant, room=room, start_date=start, end_date=end, frequency=freq,
                rent_amount=money(room.monthly_rent * months), deposit=money(room.monthly_rent),
                status=Agreement.Status.ACTIVE,
            ))
        agreements = Agreement.objects.bulk_create(agreements, batch_size=BATCH)

        # 4. charges + payments -------------------------------------------
        late_rate = 0.23 if b.code == "WR-04" else 0.05
        charges, payments = [], []
        for ag in agreements:
            schedule = list(charge_schedule(ag.start_date, ag.end_date, ag.frequency, ag.rent_amount))
            charges.extend(RentCharge(agreement=ag, due_date=d, amount=a) for d, a in schedule)

            due_so_far = [(d, a) for d, a in schedule if d <= today]
            unpaid = 0
            if due_so_far and ag.frequency != "YEARLY" and random.random() < late_rate:
                # leave the most recent 1-3 periods unpaid
                unpaid = min(len(due_so_far), random.choices([1, 2, 3], weights=[50, 35, 15])[0])
            for d, a in due_so_far[: len(due_so_far) - unpaid]:
                # ~92% pay within 3 days, the rest a bit late
                delay = random.randint(0, 3) if random.random() < 0.92 else random.randint(5, 20)
                paid_on = min(d + timedelta(days=delay), today)
                payments.append(Payment(
                    agreement=ag, amount=a, paid_on=paid_on, method=random.choice(METHODS),
                    reference=f"RCPT-{b.code[-2:]}{ag.pk:06d}-{d:%y%m}", recorded_by=b.manager,
                ))
        RentCharge.objects.bulk_create(charges, batch_size=BATCH)
        Payment.objects.bulk_create(payments, batch_size=BATCH)
        self.stdout.write(f"  {b.code}: {len(rooms)} rooms, {len(agreements)} agreements, "
                          f"{len(charges)} charges, {len(payments)} payments")

    def make_tenant(self):
        f = self.fake
        name = f.name()
        handle = "".join(ch for ch in name.lower().replace(" ", ".") if ch.isalnum() or ch == ".")
        return Tenant(
            full_name=name,
            phone=f"+9715{random.choice('024568')}{random.randint(1000000, 9999999)}",
            email=f"{handle}{random.randint(1, 99)}@example.com",
            id_number=f"784-{random.randint(1970, 2004)}-{random.randint(1000000, 9999999)}-{random.randint(1, 9)}",
            nationality=random.choice(NATIONALITIES),
        )

    # ------------------------------------------------------------ maintenance
    def create_maintenance(self, buildings):
        """~150 requests: ~90 done (each with a Maintenance expense), the rest open / in progress.
        ~3 open requests per building block a vacant room (room -> MAINTENANCE)."""
        today = self.today
        reqs, expenses, rooms_to_block = [], [], []

        for b in buildings:
            all_rooms = list(Room.objects.filter(building=b).only("id", "status", "number"))
            vacant = [r for r in all_rooms if r.status == Room.Status.AVAILABLE]
            random.shuffle(vacant)

            # blocking requests on vacant rooms (open / in progress)
            for room in vacant[:3]:
                cost_lo, cost_hi = (800, 3500)
                reqs.append((b, MaintenanceRequest(
                    room=room, description=random.choice(["Repaint after move-out", "Water heater replacement",
                                                          "Bathroom tiles cracked"]),
                    priority=random.choice(["MEDIUM", "HIGH"]), assignee=random.choice(ASSIGNEES),
                    status=random.choice(["OPEN", "IN_PROGRESS"]), blocks_room=True,
                    previous_room_status=Room.Status.AVAILABLE,
                    estimated_cost=money(random.randrange(cost_lo, cost_hi, 50)),
                    created_by=b.manager,
                ), today - timedelta(days=random.randint(1, 12))))
                room.status = Room.Status.MAINTENANCE
                rooms_to_block.append(room)

            # non-blocking requests on any room
            for _ in range(random.randint(12, 16)):
                room = random.choice(all_rooms)
                desc, (lo, hi) = random.choice(ISSUES)
                status = random.choices(["DONE", "OPEN", "IN_PROGRESS"], weights=[70, 18, 12])[0]
                created = today - timedelta(days=random.randint(1, 175))
                mr = MaintenanceRequest(
                    room=room, description=desc,
                    priority=random.choices(["LOW", "MEDIUM", "HIGH", "URGENT"], weights=[25, 45, 22, 8])[0],
                    assignee=random.choice(ASSIGNEES), status=status, created_by=b.manager,
                    estimated_cost=money(random.randrange(lo, hi, 50)),
                )
                if status == "DONE":
                    done_on = min(created + timedelta(days=random.randint(1, 6)), today)
                    mr.actual_cost = money(random.randrange(lo, hi, 50))
                    mr.completed_at = aware(done_on, 16)
                else:
                    created = today - timedelta(days=random.randint(1, 20))
                reqs.append((b, mr, created))

        MaintenanceRequest.objects.bulk_create([r for _, r, _ in reqs], batch_size=BATCH)
        Room.objects.bulk_update(rooms_to_block, ["status"], batch_size=BATCH)

        # auto_now_add ignores values on create, so backdate created_at afterwards
        for _, mr, created in reqs:
            mr.created_at = aware(created, 9)
        MaintenanceRequest.objects.bulk_update([r for _, r, _ in reqs], ["created_at"], batch_size=BATCH)

        for b, mr, _ in reqs:
            if mr.status == "DONE":
                expenses.append(Expense(
                    building=b, category=Expense.Category.MAINTENANCE, amount=mr.actual_cost,
                    date=mr.completed_at.date(), description=f"{mr.description} (room {mr.room.number})",
                    maintenance_request=mr, recorded_by=b.manager,
                ))
        Expense.objects.bulk_create(expenses, batch_size=BATCH)
        done = sum(1 for _, r, _ in reqs if r.status == "DONE")
        self.stdout.write(f"  maintenance: {len(reqs)} requests ({done} done), "
                          f"{len(rooms_to_block)} rooms in MAINTENANCE")

    # --------------------------------------------------------------- expenses
    def create_expenses(self, buildings):
        """Monthly running costs per building for the last 6 months + one large one-off in WR-02."""
        today = self.today
        first_of_month = today.replace(day=1)
        months = [add_months(first_of_month, -k) for k in range(5, -1, -1)]  # 6 months incl. current
        expenses = []
        for b in buildings:
            n_rooms = Room.objects.filter(building=b).count()
            for m in months:
                for cat, amount, desc, day in [
                    ("UTILITIES", n_rooms * random.uniform(55, 75), "DEWA electricity & water", 5),
                    ("CLEANING", random.uniform(18000, 26000), "Common area cleaning contract", 3),
                    ("SECURITY", random.uniform(22000, 30000), "Security guards & CCTV", 1),
                    ("SALARIES", random.uniform(35000, 45000), "Building staff salaries", 28),
                ]:
                    d = m.replace(day=min(day, 28))
                    if d > today:  # don't book future costs for the current month
                        continue
                    expenses.append(Expense(building=b, category=cat, amount=money(round(amount, -1)),
                                            date=d, description=f"{desc} - {m:%b %Y}", recorded_by=b.manager))
            if b.code == "WR-02":
                expenses.append(Expense(
                    building=b, category=Expense.Category.MAINTENANCE, amount=money(185000),
                    date=max(first_of_month, today - timedelta(days=4)),
                    description="Lift modernisation - both passenger lifts (one-off)", recorded_by=b.manager,
                ))
        Expense.objects.bulk_create(expenses, batch_size=BATCH)
        self.stdout.write(f"  expenses: {len(expenses)} monthly running-cost rows")

    # ---------------------------------------------------------- review requests
    def create_review_requests(self, buildings):
        """Items managers have submitted for the owner's review (some already answered)."""
        by_code = {b.code: b for b in buildings}
        items = [
            ("WR-04", "ISSUE", "Rising arrears in WR-04",
             "About a fifth of tenants are behind on rent. Requesting approval to start formal "
             "notices for tenants more than 60 days overdue.", None, "PENDING", 1),
            ("WR-07", "REPORT", "Occupancy plan for International City",
             "Occupancy is near 62%. Proposing a 1-month free offer on 12-month studio leases "
             "and listing on two more portals.", None, "PENDING", 2),
            ("WR-02", "APPROVAL", "Lift modernisation - both passenger lifts",
             "Both lifts failed inspection items. Contractor quote attached to the expense record.",
             Decimal("185000"), "APPROVED", 9),
            ("WR-05", "APPROVAL", "Replace rooftop chiller pump",
             "Pump is 11 years old and failed twice this quarter.", Decimal("14500"), "PENDING", 3),
            ("WR-09", "APPROVAL", "Repaint corridors floors 1-5",
             "Corridors show heavy wear; quote from two vendors.", Decimal("22000"), "REJECTED", 15),
            ("WR-01", "REPORT", "Monthly building report",
             "Collections on track, 3 move-outs expected next month, no major incidents.",
             None, "ACKNOWLEDGED", 6),
        ]
        rows = []
        for code, kind, title, msg, amount, status, days_ago in items:
            b = by_code[code]
            r = ReviewRequest(building=b, kind=kind, title=title, message=msg, amount=amount,
                              status=status, submitted_by=b.manager)
            if status != "PENDING":
                r.reviewed_by = User.objects.get(role="OWNER", email=OWNER_EMAIL)
                r.reviewed_at = aware(self.today - timedelta(days=max(days_ago - 2, 0)), 15)
                r.owner_comment = {"APPROVED": "Approved - proceed.", "REJECTED": "Defer to next quarter.",
                                   "ACKNOWLEDGED": "Thanks, noted."}[status]
            rows.append((r, days_ago))
        ReviewRequest.objects.bulk_create([r for r, _ in rows])
        for r, days_ago in rows:
            r.created_at = aware(self.today - timedelta(days=days_ago), 11)
        ReviewRequest.objects.bulk_update([r for r, _ in rows], ["created_at"])
        self.stdout.write(f"  review requests: {len(rows)}")

    # ---------------------------------------------------------------- summary
    def print_summary(self, seconds):
        today = self.today
        zero = Value(Decimal("0"), output_field=DecimalField(max_digits=14, decimal_places=2))
        charged = (RentCharge.objects.filter(agreement__room__building=OuterRef("pk"), due_date__lte=today)
                   .values("agreement__room__building").annotate(t=Sum("amount")).values("t"))
        paid = (Payment.objects.filter(agreement__room__building=OuterRef("pk"))
                .values("agreement__room__building").annotate(t=Sum("amount")).values("t"))
        rows = Building.objects.annotate(
            charged=Coalesce(Subquery(charged), zero), paid=Coalesce(Subquery(paid), zero),
        ).select_related("manager")

        self.stdout.write("")
        self.stdout.write(f"{'Code':6} {'Manager':12} {'Rooms':>5} {'Occ':>5} {'Occ%':>6} {'Outstanding AED':>16}")
        for b in rows:
            total = b.rooms.count()
            occ = b.rooms.filter(status=Room.Status.OCCUPIED).count()
            self.stdout.write(f"{b.code:6} {b.manager.first_name:12} {total:5} {occ:5} "
                              f"{occ / total * 100:5.1f}% {b.charged - b.paid:16,.2f}")
        self.stdout.write("")
        self.stdout.write(f"Totals: {Room.objects.count()} rooms, {Tenant.objects.count()} tenants, "
                          f"{RentCharge.objects.count()} charges, {Payment.objects.count()} payments, "
                          f"{Expense.objects.count()} expenses")
        self.stdout.write(f"Logins ({PASSWORD}): " + ", ".join(u[0] for u in USERS))
        self.stdout.write(self.style.SUCCESS(f"Seeded demo data in {seconds:.1f}s"))
