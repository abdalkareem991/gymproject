# Plus Ultra Gym

Vanilla HTML, CSS, and JavaScript front end with PHP 8 JSON APIs backed by PostgreSQL on Supabase.

## Project structure

- `modules/landing/`: public landing page and its dedicated styles; shared browser behavior lives in `shared/js/`.
- `modules/auth/`: login and registration pages and their assets.
- `modules/admin/`, `modules/staff/`, `modules/member/`, `modules/classes/`, and `modules/trainer/`: role and feature pages with their page-specific styles/scripts.
- `shared/`: shared logo, styles, and browser scripts.
- `backend/api/`: PHP JSON endpoints.
- `backend/config/`, `backend/database/`, `backend/helpers/`, and `backend/storage/`: PHP configuration, SQL schema/migrations, shared helpers, and runtime storage.
- `tests/`: local PHP checks.

## Local setup

1. Place the project under the XAMPP web root and open it through Apache, for example `http://localhost/gymproject/`. Do not use VS Code Live Server (usually port `5500`): it serves `.php` files as static content and cannot run the API.
2. Enable PHP's `pdo_pgsql` extension in the PHP configuration used by Apache. Restart Apache after changing `php.ini`.
3. Copy `.env.example` to `.env` and set `DATABASE_URL` from the Supabase connection details. The connection requires SSL; keep the database URL out of source control and never place it in browser JavaScript.
4. The tracked `backend/database/schema.sql` documents the nine application tables only. The live Supabase project is expected to already contain those tables. Do not run this file against a populated project unless you intentionally need to create a fresh schema.
5. A clean database needs an administrator account and membership plans before the application can be used. This repository does not contain seed data; create those records through a separately reviewed setup procedure.

The PDO connection is centralized in `backend/config/db.php`. It reads `DATABASE_URL` or `PGSQL`, or the standard `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, and `PGPASSWORD` variables, from the process environment or a locally ignored root `.env` file. PostgreSQL connections always require SSL, and the session timezone is set to UTC.

Apache must honor `.htaccess` overrides for this project. The root rules add security headers, disable directory listings, and preserve the original page and API URLs while serving the reorganized files. `backend/config/`, `backend/database/`, `backend/helpers/`, and `backend/storage/` deny direct web requests while remaining available to PHP includes.

## Application pages

- `modules/landing/index.html`: public landing page, available at `/` and `/index.html`.
- `modules/auth/login.html` and `modules/auth/register.html`: session-based account access, available at `/login.html` and `/register.html`.
- `modules/member/member.html`: membership overview.
- `modules/classes/classes.html`: member class schedule and bookings.
- `modules/staff/staff.html`: reception check-in and cash payments.
- `modules/trainer/trainer.html`: class scheduling, rosters, and attendance.
- `modules/admin/admin.html`: administrator analytics, payment history, and CSV reports.

The existing public routes (`member.html`, `classes.html`, `staff.html`, `trainer.html`, and `admin.html`) continue to work. API requests continue to use `/api/...` and are internally served from `backend/api/`.

## API layout

- `backend/api/auth/`: registration, login, logout, and session/CSRF state.
- `backend/api/member/`: member dashboard.
- `backend/api/staff/`: member lookup, manual check-in, configured cash or bank-transfer payments, and reception overview.
- `backend/api/admin/payment-settings.php`: reports safe fixed defaults because the selected Supabase schema has no payment settings table. Cash and bank transfer are enabled; online card payments stay disabled.
- `backend/api/member/payment-checkout.php` and `backend/api/payments/webhook.php`: return a safe unavailable response because the selected schema has no hosted checkout table.
- `backend/api/classes/`: member class schedule, booking, and booking cancellation.
- `backend/api/trainer/`: class scheduling/cancellation, trainer rosters, and attendance.
- `backend/api/admin/`: operational analytics and date-bounded payment/attendance CSV exports.

Protected write requests use the CSRF token returned by `api/auth/session.php` in the `X-CSRF-Token` request header. New registrations receive the `MEMBER` role. Create or promote trusted staff and trainer accounts through an administrator-controlled process; public registration never accepts a role value.

Class capacity and trainer time conflicts are checked in the API. Class times are stored in UTC and shown in each browser's local timezone. Staff, trainer, and administrator permissions are checked against the active database account on each protected API request.

The administrator dashboard can provision trainer and reception accounts, create membership plans, find members, and activate a membership with its payment in one database transaction. Reception staff can record both check-in and check-out.

Employee initial passwords are chosen by an administrator and must be shared directly with the employee. Serve the application over HTTPS outside local development.

Chart.js 4.5.1 is loaded from its UMD CDN distribution on the administrator dashboard. CSV reports are restricted to administrator accounts, use UTC date filters, and neutralize spreadsheet formula prefixes in text cells.

## Verification

With Apache and a configured database running, run `php tests/run.php` for unit checks, `php tests/integration-auth.php` for the authentication flow, `php tests/integration-operations.php` for plan, membership, payment, team, booking, and reception flows, and `php tests/ui-smoke.php` for page and local asset HTTP checks. Integration suites use temporary records and clean up their fixtures.
