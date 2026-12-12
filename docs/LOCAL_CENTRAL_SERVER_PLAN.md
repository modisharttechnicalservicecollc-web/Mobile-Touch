# Mobile Touch — Local Central Server Plan

## Goal

Keep the live Mobile Touch database and uploaded files on the **Branch 1 (BR-001) computer's** local SSD. Branch 1 hosts the central services; the Branch 2 and 3 computers use the same browser app over a private VPN. Do not put a live database file in a shared Windows folder and do not expose PostgreSQL directly to the public internet.

The current PC is only the development/build-test system. It is not the client's BR-001 host, and the client's branch computers are not available in this workspace. Owner clarifies that the reported 8 GB RAM and 80 GB+ free C: space apply to the client PCs; confirm the exact BR-001 central-host specs when that computer is available.

## Target layout — native Windows Services (no Docker)

```text
Central PC at Branch 1 (BR-001)
  ├─ Mobile Touch Windows Service (Express API + browser app)
  ├─ PostgreSQL Windows Service
  └─ Local SSD data directory and backup folder
          │
       Private VPN
       ┌──┴──┐
  Branch 2 PC  Branch 3 PC
```

The Owner selected a native Windows Services installer so the client does not need to open Docker Desktop. This changes the implementation path: the current API uses the Supabase JS SDK for data/auth, and the browser uses Supabase Auth/session calls. Those dependencies must be moved behind the Express API and PostgreSQL before the native installer can work. PostgreSQL and Mobile Touch will run as Windows services; branch computers will not install either service.

## Network and operating schedule

- The central PC must be powered on, connected to the internet and running the app stack whenever any branch needs Mobile Touch.
- It can be shut down normally when all branches are closed and nobody needs the app. It must start the database, API, app and VPN automatically after boot.
- Branch computers reach the central PC over a private VPN. Router/public-IP conditions must be checked; if the ISP uses CGNAT, direct inbound VPN may not work without another arrangement. Do not open the Postgres port to the public internet.
- The VPN encrypts remote network traffic. It does not make the database available if the central PC, router, ISP or power is down.
- Create encrypted backups to an external drive on a schedule and verify restoration before switching live data. A single central disk is a single point of failure.

## Client installation model

- The Branch 1 installer will install/register PostgreSQL and Mobile Touch as background Windows services, set automatic startup, configure a local data directory, and offer a health-check screen.
- Branch 2 and Branch 3 PCs use a browser and private VPN; no database, API, Docker or PostgreSQL install is needed on them. If VPN is configured at branch routers, those client PCs need no VPN app either.
- Build/test PC and actual client PCs are separate. Do not claim cross-network acceptance tests until the client PCs/router are available.
- A normal Windows Services installer is a larger engineering change than packaging the existing Supabase stack: it requires moving authentication, profile access, business queries and transaction RPCs into the native API/database architecture.

## App configuration prepared locally

- The web app reads the API base from `VITE_API_URL`; if it is blank, it targets port 5000 on the same host name used to open the web app.
- Supabase JS reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, which will point to the private self-hosted endpoint.
- The API reads `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and the server-only `SUPABASE_SECRET_KEY`.
- The API can serve the built web app when `SERVE_WEB=true`. `CORS_ORIGINS` is restricted to the configured web origin; never use `*` for the production deployment.
- Example files contain placeholders only. Do not copy real production secrets into source control or this document.
- Active web/API code does not call Supabase Storage; the shop logo is stored as a data URL in branch settings. A local database and local Supabase-compatible Auth/API endpoint are therefore the immediate storage/auth requirements. `apps/api/db.js` is an unused PostgreSQL pool helper; the active routes use Supabase JS, so changing `DATABASE_URL` alone will not move the app off its current backend.

## Migration gates — not completed

1. Branch 1 (BR-001) is selected as host. Confirm that PC's RAM/SSD, Windows version, power/internet availability, and whether Docker Desktop is already installed.
2. Confirm router/ISP can provide secure VPN reachability without a new fee. Do not create paid hosting or a paid VPN service.
3. Recover a complete public schema, constraints, indexes, RLS policies and transaction functions. The project currently has feature migrations but no complete base schema snapshot.
4. Design and implement the local PostgreSQL schema/repository and server-side login/session model. Preserve profile UUIDs, role, branch isolation, audit metadata and password hashes if a secure authorized database export confirms they can be validated by the local password verifier. Do not migrate Supabase access/refresh tokens; require a fresh sign-in after cutover.
5. Build the installer and updater. Take a recoverable backup before schema changes; upgrades replace application code and apply additive migrations without deleting business data.
6. Test with synthetic data on the development PC, including reset, backups, restore, service startup/shutdown, and interrupted upgrade recovery.
7. When client equipment is available, test BR-001 host plus BR-002/BR-003 browser clients over the actual VPN/Wi-Fi paths. Only then schedule migration of retained branches/accounts/settings/audit metadata and reconcile row counts.
8. Test normal central-PC shutdown and startup. Only after successful restore and Owner acceptance should client PCs use the new host.

## Authentication migration facts

- The browser currently uses Supabase Auth directly for owner/admin login, session polling, profile checks and password changes. Staff login also calls Supabase Auth from the API. Native mode must replace all of these with the local API.
- The public `profiles.id` foreign key points at `auth.users.id`; audit/sales/purchase/expense/transfer attribution also references `auth.users`. The native schema must replace these references with the local user table while preserving the same UUIDs.
- Read-only metadata confirms `auth.users` has an `encrypted_password` column. No credential values were read/exported. A later secure migration must validate its hash format, copy hashes without exposing them in source/logs, discard old live sessions, and verify each existing account can sign in locally.
- Public schema/function references captured from production are under `docs/reference/`. They are planning inputs only; several use Supabase `auth.uid()`/RLS helpers and need deliberate conversion before native use.

## Windows installer status

- The Owner chose a native Windows Services installer, prioritizing easy client installation and no Docker requirement.
- Client setup/update behavior and release gates are documented in `docs/WINDOWS_INSTALLER_SPEC.md`.
- No runnable installer exists yet. Registering the current API as a service would still use Supabase, so it would not meet the local-only storage requirement. Move authentication, web data calls, API queries/RPCs and transaction boundaries to local PostgreSQL before packaging.
- The development machine is not the client host. Do not install PostgreSQL/services, alter firewall/VPN/router settings or claim cross-branch acceptance from this machine. Verify the actual BR-001 Windows version/hardware and no-fee VPN capability when client equipment is available.
- VPN direction: evaluate free/open-source WireGuard as a site-to-site router VPN first. Do not assume Tailscale/ZeroTier personal free plans are licensed for commercial shop use. Confirm router support, public reachability/CGNAT, and ISP/router cost before calling VPN free or configuring it.
- Owner reports BR-001/002/003 each have a separate JioFiber connection. Different Wi-Fi networks are not a problem; verify inbound reachability/CGNAT (and possible IPv6 behavior) on the actual lines before selecting router WireGuard. No router credentials or settings have been requested or changed.
- Owner says the development system also uses JioFiber. This may guide local development/network assumptions, but it cannot substitute for testing the three separate client routers. Keep app networking configurable and ISP-independent.

No Docker installation, PostgreSQL/Windows service installation, VPN/router change, schema migration, production endpoint change or new business record creation has been performed as part of this plan.

## Native API Route Coverage & Migration Plan (On Hold)

| Route Prefix | File | Native `mt1_` Support | What Is Needed for Native Mode |
| --- | --- | --- | --- |
| `/api/native/auth` | `routes/nativeAuth.js` | Yes | Already native PostgreSQL (`local_auth_users` / `local_auth_sessions`). |
| `/api/auth/profile` | `routes/profile.js` | Yes | Already supports `mt1_` via `authenticate({ allowNative: true })`. |
| `/api/dashboard` | `routes/dashboard.js` | Yes | Already queries local Postgres when `req.authMode === "native"`. |
| `/api/billing` | `routes/billing.js` | Yes | Already queries local Postgres when `req.authMode === "native"`. |
| `/api/products` | `routes/products.js` | Yes | Already supports native `GET`/`POST`/`PATCH` for products & categories. |
| `/api/suppliers` | `routes/suppliers.js` | Partial (`GET` only) | Add native SQL + audit inserts for `POST /` and `PATCH /:id`. |
| `/api/sales` | `routes/sales.js` | No | Port `create_sale_transaction`, `cancel_sale_transaction`, `generate_branch_invoice_number`; add native `GET /` & RPC calls. |
| `/api/purchases` | `routes/purchases.js` | No | Port `create_purchase_transaction` & `create_purchase_transaction_with_supplier`; add native `POST /`. |
| `/api/inventory` | `routes/inventory.js` | No | Port stock adjustment and transfer RPCs; add native queries for inventory, availability, adjustments, transfers. |
| `/api/customers` | `routes/customers.js` | No | Add native SQL for `GET /`, `GET /lookup`, `POST /`, `PATCH /:id` + `audit_logs`. |
| `/api/expenses` | `routes/expenses.js` | No | Add native SQL for `GET /`, `POST /` + `audit_logs` in a Postgres transaction. |
| `/api/accounting` | `routes/accounting.js` | No | Add native SQL aggregation for `sales`, `expenses`, `branches`, `expense_categories`. |
| `/api/settings` | `routes/settings.js` | No | Add native SQL for `GET /`, `PATCH /profile`, `PATCH /branch` + `audit_logs` in a transaction. |
| `/api/staff` | `routes/staff.js` | No | Port `create_staff_account_with_audit` & `manage_staff_account`; replace `supabaseAdmin.auth.admin` with `local_auth_users`. |
| `/api/reset` | `routes/reset.js` | No | Port `reset_business_data` to `native/002_local_functions.sql` and call via `getNativePool()`. |

### Migration Steps (When Resumed)
1. Port all 12 transactional PostgreSQL functions into `apps/api/migrations/native/002_local_functions.sql` without Supabase `auth.uid()`/RLS assumptions.
2. Add a data-access layer (`apps/api/repositories/`) that switches between Supabase and `getNativePool()` based on `req.authMode === "native"`, enabling `allowNative: true` route-by-route.
3. Add a `VITE_AUTH_MODE=native` switch in `apps/web/src/Auth.tsx`, `lib/api.ts`, and `Settings.tsx` to sign in and change passwords against `/api/native/auth`.
