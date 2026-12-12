# Mobile Touch Windows Installer Specification

Status: design and implementation gates only. No installer is ready to distribute.

## Client experience

### Branch 1 (BR-001) central PC

1. Owner runs one signed `MobileTouch-Setup.exe` as an administrator.
2. Setup checks Windows version, free disk space, RAM, administrator rights and port conflicts. It shows a clear failure message instead of silently skipping a requirement.
3. Setup installs the local PostgreSQL database service and Mobile Touch application service, creates protected data and backup folders, configures automatic startup and opens only the app port for the private network profile.
4. Setup presents a local health check and the browser address for the owner. It must not expose PostgreSQL to the public network.
5. After restart, Windows starts both services automatically. The owner can shut down the PC when every branch is closed; remote branches cannot use the app while the host is off.

### Branch 2 and Branch 3 computers

- Use the browser over the private VPN to open the BR-001 app address.
- They do not install PostgreSQL, Docker, the API or the desktop app. If VPN is configured on the routers, no VPN app is needed on those PCs.

## Update experience

`MobileTouch-Update.exe` must identify the installed version, verify the update package, create and verify a database backup, stop the app service, apply only reviewed additive migrations, replace app files, run health checks and restart the service. If any step fails, it must restore the prior app version and database backup and report the recovery result. Updates must never reset, truncate or replace business data.

The installer and updater must not require a paid subscription, cloud storage, Docker Desktop, or an internet connection after a complete offline package is prepared. The private VPN/router itself still needs to be available for inter-branch use; verify its no-fee capability on the actual client network before acceptance.

## Private VPN direction

- Preferred evaluation: WireGuard site-to-site tunnels on VPN-capable branch routers. WireGuard software/protocol is free and open source; we configure an existing standard VPN rather than invent a new one. This can keep the branch PCs browser-only.
- This is not yet confirmed to be zero-cost. The routers must support the required WireGuard mode, and the Branch 1 router must be reachable from the other locations. A public/reachable IP, ISP plan, router upgrade, or configuration assistance could add a cost. CGNAT can block inbound connectivity. Check all three routers and ISPs before promising this setup.
- Owner reports all three client branches use separate JioFiber connections. Separate connections are compatible with site-to-site VPN in principle, but the BR-001 host must be reachable. Residential JioFiber may use IPv4 CGNAT; verify WAN/public address and IPv6/firewall behavior on each actual line. Do not assume router port-forwarding is reachable from outside or promise a zero-cost setup before that check. Jio's business HSI advertises static IP, but it is a different service and its price/availability must be confirmed directly with Jio.
- Owner also reports the current development system uses JioFiber. Use it as a development-network reference only. Keep the app network-agnostic: installer configuration supplies the host address; VPN/router configuration remains specific to each client site. A shared ISP brand does not mean the connections share one LAN or bypass CGNAT.
- Do not rely on the free personal tiers of Tailscale or ZeroTier for the client's commercial shop: their current official pricing pages restrict those free tiers to personal/non-commercial use. Their commercial offerings are paid.
- If existing routers cannot run WireGuard, evaluate replacement/router-side options first. Installing VPN apps on PCs is a fallback and adds client setup, so it is not the preferred client experience.
- No VPN account, software, router, firewall, port-forwarding or ISP setting has been changed.

## Non-negotiable implementation gates

1. Replace Supabase Auth in the browser and API with local API authentication, password management and revocable local sessions.
2. Replace active Supabase query-builder calls in all API routes and direct browser database calls with API endpoints backed by local PostgreSQL. Preserve role/branch authorization and audit attribution.
3. Rebuild every transaction as a PostgreSQL transaction, including sales, cancellations, purchase entry, stock adjustments/transfers, staff operations, expenses, reset, and audit writes.
4. Produce a complete, versioned empty-install schema and a one-way, reviewed migration path. The captured legacy Supabase function/schema snapshots are references only; do not apply them as-is.
5. Implement encrypted backup/restore, startup health checks, service install/uninstall and interrupted-update recovery using synthetic data on the development computer.
6. Produce and verify installer packages on supported Windows editions. Confirm the actual BR-001 host hardware/Windows build and router/VPN path before client installation.
7. Migrate retained business data only after an authorized, secure backup/import rehearsal, successful restore and Owner approval. No production cutover is authorized by this installer request.
8. Complete 10–15 test runs, including a second separate system and actual Branch 2/3 network access, before handover. Do not claim these are complete while client devices are unavailable.

## Current assessment

The existing app is not yet installable as a local-only Windows service. `apps/api/index.js` initializes the Supabase admin client and the active routes use Supabase queries/RPCs. The web client also calls Supabase Auth and some tables directly. `apps/api/db.js` has a PostgreSQL pool helper, but the active routes do not use it. Registering the current API as a Windows service would still depend on Supabase and would not meet the local-storage requirement.

The development/build computer is separate from the future client PCs. The previously reported 8 GB RAM and 80 GB+ free disk apply to client PCs, but the exact BR-001 host specs and Windows version are not yet verified. Do not install services or change Windows/network settings on the development computer as a substitute for client acceptance.

## Local conversion work map

1. Build and review a complete native PostgreSQL base schema from the captured metadata plus the application's actual route/query requirements. Keep legacy snapshots as references; validate every constraint, index, trigger, view and security rule.
2. Add local password/session authentication and one server-side authorization middleware. Replace Supabase Auth in `apps/web/src/Auth.tsx`, `App.tsx`, and account settings, and remove frontend Supabase session assumptions.
3. Move browser-direct reads in `Dashboard.tsx`, `Billing.tsx`, `Purchases.tsx`, `Products.tsx`, `Inventory.tsx`, and other screens behind authenticated API endpoints.
4. Replace Supabase query-builder and RPC use in `apps/api/routes/` (staff, sales, purchases, suppliers, products, inventory, customers, expenses, settings, accounting, reset) with PostgreSQL repositories and explicit transactions.
5. Run focused synthetic-data checks for role/branch isolation and each business transaction before enabling native service packaging.

### First coding milestone

- Added `apps/api/migrations/native/001_local_schema.sql` as a preliminary native schema source: it defines the business tables from captured metadata and local authentication user/session tables. It has not been executed or integrated with the current API.
- Added `apps/api/scripts/migrate-native.js` and the `npm run db:migrate:native` command. It requires a separate `NATIVE_DATABASE_URL`, refuses non-loopback hosts, serializes runs, records SHA-256 checksums, and applies each SQL migration transactionally. It is manual-only and does not run at API startup.
- Consolidated native PostgreSQL URL validation and pool creation in `apps/api/nativeDatabase.js`; the existing unused `apps/api/db.js` helper now uses this guarded native connection instead of a generic `DATABASE_URL`. No current route imports this helper yet.
- Added `apps/api/test/nativeDatabase.test.js` for local URL acceptance and rejection cases. API test command now runs Node's test runner; these tests exercise URL validation only and do not connect to any database.
- The legacy report view and Supabase RLS policies/triggers/functions are intentionally not copied as-is. Convert and review those behaviors alongside the corresponding authenticated API transactions before using this schema for application startup or data import.

### Native authentication slice

- Added `/api/native/auth/login`, `/session` (GET/DELETE), and `/password` endpoints. Login accepts email or 10-digit mobile; sessions use random bearer tokens with only SHA-256 digests stored in PostgreSQL, expire after 12 hours, and are revoked on logout/password update. Password verification/update uses PostgreSQL `pgcrypto` bcrypt functions.
- These endpoints are an isolated native slice only. Existing browser login and business routes still use Supabase; no frontend cutover or PostgreSQL integration run has been done. Protect and validate the full local mode before client use, including rate limiting and account/session migration behavior.

### Browser-to-API transition

- Moved Dashboard summary and recent-transaction reads from browser-direct Supabase calls to `GET /api/dashboard`. The API derives the user's role/branch from the verified session, keeps owner cross-branch access, and paginates today's completed bills so totals do not stop at the first 1,000 rows.
- This endpoint still queries Supabase server-side for compatibility during the transition. It is now isolated for the later PostgreSQL repository port; no sales or other business records were changed.
- Products already used API endpoints for product/category operations; removed its extra browser-direct profile query and returned the server-verified role from `GET /api/products`. Authentication still supplies a Supabase bearer token during this migration phase.
- Moved Billing's product/category/selected-stock/branch-invoice/profile reads to `GET /api/billing/catalog`. The server enforces staff/admin assigned-branch restrictions, returns the correct branch invoice settings and permitted branch stock, and the browser no longer reads those tables directly. This transitional API endpoint still queries Supabase server-side.
- Moved Purchases catalog/profile/branch reads to the existing authenticated `GET /api/products` endpoint and supplier list reads to `GET /api/suppliers`. Purchases filters inactive products/suppliers while retaining server-enforced branch scope. Purchase submission continues through its existing API endpoint.
- Moved the main app's recurring profile/role check to `GET /api/auth/profile`; the browser still uses Supabase Auth for session lifecycle, but no longer reads the `profiles` table directly. The server returns inactive/unauthorized status for the existing UI sign-out behavior.

### First PostgreSQL-backed business read

- Added versioned `mt1_` local bearer tokens and shared lookup in `apps/api/nativeSessions.js`; only the token digest is queried from local `local_auth_sessions`.
- `GET /api/dashboard` now has a native-session path that reads the same dashboard totals/recent bills from local PostgreSQL using parameterized SQL, while retaining the current Supabase-token path during the transition.
- `GET /api/auth/profile` also recognizes `mt1_` local sessions and returns the local profile; Supabase-token behavior remains for the current app.
- `GET /api/billing/catalog` supports both auth paths; native sessions read branches, active products/categories, branch stock and invoice settings from local PostgreSQL with owner/admin/staff branch restrictions.
- `GET /api/products` and `/api/products/categories` now support native sessions with local PostgreSQL reads and owner/admin branch scoping. `GET /api/suppliers` also reads locally for native owner/admin sessions; its existing Supabase path is retained.
- This local path is not database-integration-tested because this development setup has no configured local PostgreSQL instance. Do not switch the browser login to native mode yet; other business endpoints remain Supabase-backed.
