# Hostel Management System

A React and TypeScript student/admin portal backed by an Express API and PostgreSQL. The interface follows the supplied Hostel Management System design: navy navigation, compact white cards, hostel-specific language, and Ghana Cedi amounts.

## Requirements

- Node.js 24+
- PostgreSQL 14+

## Local setup (Windows PowerShell)

1. Install the root and frontend packages:

   ```powershell
   npm.cmd install
   npm.cmd --prefix client install
   ```

2. Create a PostgreSQL database named `hostel_system`, then copy the environment template:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Edit `.env` and set `DATABASE_URL`, a unique `JWT_SECRET` of at least 32 characters, and administrator email/password. The administrator password must be at least 12 characters. To load the Figma sample student and records, also set `DEMO_STUDENT_PASSWORD` (at least 12 characters).

   The sample account is Ama Serwaa Mensah (`DEMO_STUDENT_EMAIL`, default `ama.mensah@example.com`) in Block B, Room B-204, Bed 2. Its GH₵4,800 fee includes GH₵3,200 in sample instalments and a GH₵1,600 balance. Passwords are never provided in source code; choose them in `.env`.
   If that email already belongs to a non-student account, the optional sample records are skipped without changing the existing account.

4. Start the frontend and API:

   ```powershell
   npm.cmd run dev
   ```

   Open `http://localhost:5173`. The API listens on `http://localhost:3001`. On its first start, it applies unapplied migrations and inserts any configured sample data. Later restarts preserve existing data.

Students can create an account from the sign-in page. The administrator account is created from `ADMIN_EMAIL` and `ADMIN_PASSWORD` when the API starts.

## Database and security

- SQL migrations are applied once and tracked in `schema_migrations`; the application does not drop or reset tables on startup.
- Active bookings are protected by a partial unique database index on beds with `pending` or `approved` requests. Booking creation also locks the bed row and checks availability inside a transaction.
- Passwords are hashed with bcrypt. JWT configuration is required from `.env`; role checks are enforced by API middleware and by role-aware navigation.
- Set `TEST_DATABASE_URL` to a disposable PostgreSQL database to run the database integration test. The test only inserts and cleans up its own uniquely identified records.

## Useful commands

```powershell
npm.cmd run dev       # frontend and API in watch mode
npm.cmd start         # serve API and built frontend (run npm.cmd run build first)
npm.cmd run migrate   # apply pending database migrations
npm.cmd test          # unit, database (when configured), and Rooms page tests
npm.cmd run lint      # lint frontend and backend
npm.cmd run build     # TypeScript check and production frontend build
```

## Roles

- **Student:** dashboard, room browsing, bed requests, own bookings, maintenance tickets, fees, notifications, and profile.
- **Hostel Administrator:** admin dashboard, booking approvals/assignments/releases, maintenance updates, fees, user accounts, and role management.
- **Cleaning Staff:** room browsing and maintenance ticket updates.
- **Mess Administrator:** room browsing and fee instalment recording.

## CI

GitHub Actions runs lint, automated tests (including PostgreSQL integrity tests), and the production build on pushes and pull requests.
