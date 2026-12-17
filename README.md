# Waha Residences ERP

A property management prototype for a portfolio of 9 residential buildings (about 5,800 rooms). The owner sees the whole portfolio; each building manager works only on the buildings assigned to them. Every figure on screen is calculated from the underlying records: rooms, agreements, rent charges, payments and expenses. No totals are stored.

**Live demo:** https://REPLACE-WITH-VERCEL-APP.vercel.app  
**API:** https://REPLACE-WITH-RENDER-HOST.onrender.com/api/health/

The API runs on Render's free plan and sleeps after 15 minutes without traffic. The first request after that can take about a minute. After that it responds normally.

| Login | Role | Buildings |
|---|---|---|
| admin@gmail.com | Owner | All 9 |
| manager.a@waha.demo | Manager (Sara Khan) | WR-01, WR-02, WR-03 |
| manager.b@waha.demo | Manager (Ravi Menon) | WR-04, WR-05, WR-06 |
| manager.c@waha.demo | Manager (Layla Nasser) | WR-07, WR-08, WR-09 |

The password for all four is `Demo@2026`. All data is synthetic.

---

## Contents

1. [Features](#features)
2. [The five scenarios](#the-five-scenarios)
3. [Architecture](#architecture)
4. [Database design](#database-design)
5. [Business rules and calculations](#business-rules-and-calculations)
6. [Security](#security)
7. [Performance](#performance)
8. [Local setup](#local-setup)
9. [Deployment](#deployment)
10. [Assumptions](#assumptions)
11. [Known limitations](#known-limitations)
12. [Path to production](#path-to-production)
13. [Accounting software integration](#accounting-software-integration)

---

## Features

**Executive dashboard.** Ten KPI cards: buildings, rooms, occupied, vacant, occupancy rate, expected monthly income, collected this month, outstanding, expenses and operating profit. Every card and chart bar opens the filtered list behind the number. The dashboard also has occupancy and outstanding charts by building, a 6-month trend of rent collected against expenses, a building performance table, a manager comparison (owner only), alerts, pending review requests and recent activity.

**Buildings and rooms.** Each building card shows occupancy, income, outstanding rent, expenses and a health score. The room grid has floor tabs, a status filter, search by room number or tenant name, and 100 rooms per page. Clicking a room opens a side panel with the tenant, agreement, balance, actions and history.

**Tenant lifecycle.**
- A 4-step onboarding wizard (room, tenant, agreement, first payment) saved as one database transaction.
- Renewal creates a new agreement linked to the old one.
- Checkout ends the agreement, removes future charges, frees the room and works out the deposit refund.
- Double booking is impossible: the database itself rejects it.

**Finance.**
- Overdue list with balance and days overdue.
- Payment recording.
- Profit and loss per building by month, plus the expense mix.
- Expenses by category.

**Maintenance.** Requests have a priority and an assignee, and move from Open to In progress to Done. A request can mark the room as unavailable, which sets it to Maintenance. Completing the request puts the room back to its previous status and records the actual cost as a building expense.

**Alerts and reports.**
- Overdue rent.
- Agreements ending within 30, 60 or 90 days.
- Vacant rooms.
- Unresolved maintenance.
- Underperforming buildings.
- Expenses of AED 50,000 or more.

Each list can be exported as CSV.

**Extras.**
- **Activity log:** every write is recorded in the same transaction as the change.
- **WhatsApp payment reminder:** builds a pre-filled message to the tenant and logs that it was sent.
- **Building health score:** see [Business rules and calculations](#business-rules-and-calculations).
- **Review requests:** a manager submits an approval, report or issue, and the owner approves, rejects or acknowledges it.
- **Reassignment:** the owner moves buildings between managers; access changes at once.

**User experience.**
- Every form is validated in the browser with zod and again on the server. Server field errors appear next to the matching input.
- Successful actions show a toast.
- Filters, pages and open panels live in the URL, so any view can be bookmarked or shared.
- The layout is responsive: on a phone the sidebar becomes a menu.

## The five scenarios

| # | Scenario | Where to see it |
|---|---|---|
| 1 | Owner review | Owner dashboard: WR-07 has the lowest occupancy (62%) and WR-04 the highest outstanding rent (AED 1.68M). Click WR-04's bar to see its overdue tenants, then open an agreement to see the charges and payments behind the balance. |
| 2 | Onboarding | As Manager A: Buildings, then WR-01, filter Available, pick a room and choose Onboard tenant. After submitting, the room turns Occupied, building occupancy rises, and the owner's dashboard updates. |
| 3 | Overdue payment | As Manager A: Payments, Overdue tab, Record payment. The balance falls, and the owner's outstanding total drops by exactly the amount paid. |
| 4 | Maintenance | Create a request on a room with "Room unavailable" ticked: the room turns Maintenance. Complete it with a cost of AED 850: the room returns to its previous status and building expenses rise by 850. |
| 5 | Access control | As Manager A, open `/buildings/4` (WR-04, Manager B's building). The API answers 403 "You do not have access to this building." and the page shows it. The owner opens the same page normally. |

Automated tests cover all five scenarios. See [Tests](#tests).

## Architecture

```
Browser ── React SPA (Vercel)
              │  same origin: /api/* is rewritten to the API, so the auth cookies are first-party
              ▼
         Django REST API (Render, gunicorn)
              │  services.py: atomic transactions and row locks
              ▼
         PostgreSQL (Neon)
```

| Layer | Choice | Why |
|---|---|---|
| API | Python 3.13, Django 5.2, Django REST Framework | ORM, migrations, auth, admin and database constraints out of the box, so the effort goes into business rules |
| Auth | JWT (simplejwt) in httpOnly cookies, plus CSRF | Tokens are never readable by JavaScript; see [Security](#security) |
| Database | PostgreSQL 17 | Conditional unique constraints, fast `GROUP BY` and subqueries |
| Frontend | React 19, TypeScript, Vite | Typed, fast builds |
| Data fetching | TanStack Query, axios | Caching; after every write the affected data reloads, so the dashboard stays in sync |
| UI | Tailwind CSS 4, shadcn/ui, Recharts, react-hook-form + zod | Consistent, responsive, with validated forms |

### Backend apps

| App | Owns |
|---|---|
| `accounts` | `User` with role Owner or Manager; login, refresh, logout, `/me`; manager list and building assignments |
| `properties` | `Building`, `Room`; room grid and room detail |
| `tenancy` | `Tenant`, `Agreement`, `RentCharge`, `Payment`; onboarding, renewal, checkout, payments, overdue list |
| `operations` | `MaintenanceRequest`, `Expense`, `ReviewRequest` |
| `audit` | `AuditLog` and the `log_action` helper |
| `core` | Access control (`access.py`, `mixins.py`, `permissions.py`), metrics in SQL (`metrics.py`), dashboard, alerts and finance reports (`reports.py`), the `seed_demo` command |

Views stay thin. Every write goes through a function in that app's `services.py` (for example `onboard_tenant` or `complete_maintenance`). Each such function runs in `transaction.atomic()`, locks the rows it changes with `select_for_update()`, checks building access and writes the audit log entry.

### Frontend layout

`src/lib` holds the API client, query hooks, types and formatting. `src/auth` holds the session provider. `src/components` holds shared UI: KPI cards, status badges, dialogs, charts, the room panel and filters. `src/pages` has one file per screen. Each page is loaded the first time it is opened.

## Database design

```
User (role) ──< Building ──< Room ──< Agreement >── Tenant
                   │                    │
                   │                    ├──< RentCharge   (one row per rent period)
                   │                    └──< Payment
                   ├──< Expense ──○ MaintenanceRequest >── Room
                   ├──< ReviewRequest
                   └──< AuditLog
```

**Key constraints and indexes:**
- `one_active_agreement_per_room`: a unique constraint on `Agreement.room` that applies only where `status = 'ACTIVE'`. PostgreSQL itself rejects a second active agreement on a room, even if two managers submit at the same moment. The service layer also checks first, so the user sees a clear error message rather than a database error.
- `uniq_room_number` on (building, number).
- Check constraints: rent is positive, and an agreement ends after it starts.
- Indexes on room (building, status) and (building, floor), agreement (status, end_date), and the date columns used by reports.

**Why totals are calculated, not stored.** Outstanding balances, collection rates, profit and occupancy are all aggregated in SQL from the rows above. That makes it impossible for a stored total to drift away from the records it summarises.

## Business rules and calculations

All of these live in `backend/core/metrics.py` and `backend/core/reports.py`.

| Figure | Definition |
|---|---|
| Rent charges | Created for the whole term when an agreement starts: one per month, quarter or year, each due at the start of its period |
| Outstanding balance | Sum of charges due on or before today, minus all payments on the agreement |
| Overdue | Outstanding balance above 0. Days overdue are counted from the oldest unpaid charge (payments clear the oldest charges first) |
| Expected monthly income | Active agreements' rent converted to a monthly figure (quarterly ÷ 3, yearly ÷ 12) |
| Collected | Payments received in the period |
| Collection rate | 1 − outstanding ÷ rent that fell due in the last 90 days |
| Operating profit | Collected − expenses for the month |
| Occupancy | Occupied rooms ÷ all rooms |
| Health score (0–100) | 50% occupancy + 35% collection + 15% × (1 − expenses ÷ expected income). Occupancy scores 0 at 50% or less and full marks at 95%; collection scores 0 at 70% or less and full marks at 100%. Red below 60, amber 60–79, green 80 and above |
| Underperforming | Occupancy below 75%, collection below 85%, or health below 60 |

Thresholds are constants at the top of `core/reports.py`, so they are easy to change.

**Lifecycle rules:**
- A room must be Available or Reserved to onboard a tenant.
- A payment cannot be dated in the future, and cannot exceed what remains for the whole agreement term. Advance payments are allowed.
- At checkout, charges after the checkout date are removed. The deposit refund is the deposit minus any unpaid balance, never below zero.
- A maintenance request that blocks the room remembers the room's previous status and restores it when completed. If the tenant checks out while a blocking request is open, the room becomes Available when the work is done.

## Security

- **Access control is enforced by the server.**
  - `accessible_building_ids(user)` returns all buildings for the owner and only the assigned ones for a manager.
  - `BuildingScopedMixin` filters every list. On detail URLs for another manager's building it returns 403 rather than 404, so the refusal is explicit.
  - Every write service calls `assert_building_access` before changing anything.
  - Owner-only endpoints (assignments, managers, responding to reviews) use an `IsOwner` permission.
  - The default permission is `IsAuthenticated`, so nothing is public by accident.
  - Hiding menu items in React is only a convenience.
- **Tokens never reach JavaScript.**
  - Login sets a 15-minute access token and a 7-day refresh token as httpOnly, Secure, SameSite=Lax cookies.
  - The refresh cookie is sent only to `/api/auth/`.
  - Each refresh issues a new refresh token and blacklists the old one. Logout blacklists it too.
- **CSRF protection.** Because cookies are sent automatically, every write must include the CSRF token in the `X-CSRFToken` header. The token cookie itself is readable by design.
- **Rate limiting.** Login is limited to 10 attempts per minute.
- **Errors.** A response of 401 means "sign in again", and the client refreshes the session once without the user noticing. A response of 403 means "no access to this building".
- **Validation.** Serializers validate every input on the server, whatever the client sends.
- **Audit log.** Every write, every login and every reassignment is recorded with the user, building and details.

## Performance

- Every list is paginated on the server: 25 records per page for tables, 100 for the room grid. The browser never loads all 5,800 rooms.
- All aggregates run in SQL: correlated subqueries with `Sum` and `Count`, and conditional counts. Detail queries use `select_related` to avoid N+1 queries. The dashboard needs about 17 queries in total.
- Indexes match the filters the screens use.
- The seed command bulk-inserts about 90,000 rows in about 10 seconds.
- Measured locally on the full data set: room grid about 25 ms, overdue list 70–200 ms, buildings about 200 ms, dashboard about 400 ms.
- The frontend loads each page on demand and caches responses. After each write, the cached data is reloaded.

## Local setup

Requirements: Python 3.12+, Node 20+, and Docker (or any PostgreSQL 14+).

```bash
# 1. Database (PostgreSQL 17 in Docker on port 5433)
docker run -d --name waha-pg -e POSTGRES_USER=waha -e POSTGRES_PASSWORD=waha -e POSTGRES_DB=waha \
  -p 5433:5432 -v waha-pgdata:/var/lib/postgresql/data postgres:17

# 2. API
python -m venv .venv
source .venv/bin/activate              # Windows: .venv\Scripts\activate
pip install -r backend/requirements.txt
cp backend/.env.example backend/.env    # defaults point at the Docker database
cd backend
python manage.py migrate
python manage.py seed_demo              # wipes and recreates the demo data (about 10 s)
python manage.py runserver              # http://localhost:8000

# 3. Frontend (second terminal)
cd frontend
npm install
cp .env.example .env
npm run dev                             # http://localhost:5173
```

In development, Vite forwards `/api` to `localhost:8000`, so the browser sees a single origin, just as it does in production.

### Tests

```bash
cd backend
python manage.py test
```

There are 29 tests:
- Auth cookies and CSRF.
- Building scoping and 403s, and owner-only reassignment.
- Scenarios 2–4.
- Double booking, all-or-nothing onboarding, date and amount validation, renewal and checkout.
- The health score scale.

## Deployment

| Part | Host | Config |
|---|---|---|
| Database | Neon (free) | Connection string only |
| API | Render (free) | [`render.yaml`](render.yaml) |
| Frontend | Vercel (free) | [`frontend/vercel.json`](frontend/vercel.json) |

1. **Neon:** create a project and copy its connection string (`postgresql://…?sslmode=require`).
2. **Render:** choose New, then Blueprint, and pick this repository. Fill in `DATABASE_URL` (the Neon string), and set `CSRF_TRUSTED_ORIGINS` and `CORS_ALLOWED_ORIGINS` to the Vercel URL. The build installs dependencies, collects static files and runs migrations. `SECRET_KEY` is generated for you.
3. **Seed the production database** from your machine: `DATABASE_URL="<neon string>" python manage.py seed_demo`.
4. **Vercel:** import the repository with Root Directory set to `frontend`. In `frontend/vercel.json`, replace `REPLACE-WITH-RENDER-HOST` with the Render host name. Vercel serves the React build and forwards `/api/*` to Render, so the auth cookies belong to the Vercel domain and stay `SameSite=Lax`.

## Assumptions

- One tenant (one agreement) per room at a time. Roommates or shared rooms are out of scope.
- All amounts are in AED. VAT is not applied, because residential rent in the UAE is generally exempt.
- Rent is charged per period (monthly, quarterly or yearly), due at the start of each period, for the whole agreement term.
- Deposits are held, not counted as income. At checkout they are refunded minus any unpaid balance.
- A payment is applied to the agreement as a whole. For the overdue age, it clears the oldest charges first.
- A manager can have any number of buildings, and a building has at most one manager. The owner has no limit.
- Expenses belong to a building. Maintenance costs become an expense when the request is completed.
- "This month" and "today" use the Asia/Dubai time zone.
- The demo data is generated relative to today's date, so it always looks current. A fixed random seed makes every run produce the same numbers.

## Known limitations

- Payment reminders open WhatsApp with a pre-filled message. No email or SMS is actually sent.
- There is no accounting ledger, invoices or VAT handling. The ERP feeds an accounting system (see below).
- No file uploads, such as Emirates ID copies or signed contracts.
- No user management screen: users are created by the seed command or in Django admin.
- No partial-month (pro-rata) rent, late fees or rent increases on renewal beyond a manually entered rent.
- Tests cover money rules, the scenarios and access control. There are no browser end-to-end tests yet.
- On the free plans the API sleeps after 15 minutes idle, and the database has limited storage and compute.

## Path to production

1. **Reliability.** Paid always-on hosting, managed Postgres with daily backups and point-in-time recovery, separate staging and production environments, and a health monitor with alerts.
2. **Engineering.**
   - CI running the tests and type checks on every pull request.
   - Browser end-to-end tests (Playwright) for the five scenarios.
   - Error tracking (Sentry).
   - Structured logs.
3. **Security.**
   - Two-factor authentication for the owner and password reset by email.
   - Rate limiting per user.
   - A content security policy.
   - Regular dependency updates.
   - A data retention policy for tenant identity data.
4. **Background jobs.** A task queue (Celery or RQ with Redis) for reminders, a monthly PDF report emailed to the owner, and the accounting sync.
5. **Product.**
   - A tenant self-service portal.
   - Online payments (Network International or Stripe).
   - Document uploads.
   - Late fees and pro-rata rent.
   - Ejari registration export.
   - A mobile app on the same API.
6. **Scale.** Materialised monthly summaries if the portfolio grows by an order of magnitude, read replicas for reporting, and caching of dashboard aggregates.

## Accounting software integration

The ERP stays the source of truth for operations: rooms, tenants, agreements and maintenance. The accounting system (Xero, QuickBooks, Zoho Books or Odoo) stays the source of truth for the ledger.

| ERP record | Accounting record |
|---|---|
| Tenant | Contact / customer |
| RentCharge | Sales invoice (rent income account), dated on its due date |
| Payment | Payment or receipt applied to that tenant's open invoices |
| Deposit | Liability account (security deposits held); released or refunded at checkout |
| Expense | Bill or spend money, by category account |
| Building | Tracking category or cost centre, so profit and loss can be reported per building |

**How the sync would work:**
- An outbox table records each new charge, payment or expense in the same transaction that creates it.
- A background worker pushes the outbox through the accounting API using OAuth 2.0. It retries with backoff and uses the ERP record id as an idempotency key, so nothing is posted twice.
- The returned accounting id is stored on the ERP record for reconciliation.
- Bank feeds are reconciled in the accounting system. Payments recorded there can be fetched back through webhooks.
- A nightly job compares totals per building and month between the two systems and raises an alert on any difference.
