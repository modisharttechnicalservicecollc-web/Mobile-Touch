# Mobile Touch Project Master Record

**Purpose:** This is the durable handover for future Mobile Touch work. Read it before changing the project, then inspect the referenced source files because code is the final source of truth.

**Project folder:** `H:\Mobile Touch`  
**Last consolidated:** 2026-12-11  
**Project version shown in UI:** 1.0  
**Working rule:** Preserve existing users, branches, products, stock, sales, purchases, expenses, customers, suppliers, and audit history. Never create a test sale/invoice or mutate business data unless the owner explicitly asks.

---

## 1. Project at a glance

Mobile Touch is a multi-branch mobile-accessories shop management system. The current project is a browser-based React application plus a local Express API, using Supabase for authentication and hosted Postgres data.

```text
H:\Mobile Touch\
  apps\
    web\       React + TypeScript + Vite user interface
    api\       Express API, Supabase access, and SQL migrations
  packages\
    shared\    currently no shared package source files
  backups\    local recovery copies; inspect before touching
  docs\       project documentation location
```

The owner works on Windows. The development UI is served by Vite, usually at `http://localhost:5173`; the API usually listens on port `5000`. A prior Vite run reported that PID `20704` already owned port 5173. Check the currently running process before starting another copy; do not kill a process just because Vite reports a lock.

## 2. Technology and project commands

- Web: React 19, TypeScript 6, Vite 8, Supabase JS.
- API: Node.js CommonJS, Express 5, Supabase JS, dotenv; `pg` is also listed in API dependencies.
- Repository root uses npm workspaces for `apps/web`, `apps/api`, and `packages/shared`.
- API JSON request limit is 2 MB (needed for the current invoice-logo data URL upload).
- Browser Supabase client uses the publishable key. The API uses the secret service key and must keep it server-side.

### Start locally

1. API: open a terminal in `H:\Mobile Touch\apps\api` and run `node index.js`.
2. Web: open another terminal in `H:\Mobile Touch\apps\web` and run `npm.cmd run dev`.
3. Open the Vite URL shown by the web terminal, normally `http://localhost:5173`.
4. If starting the API with `SERVE_WEB=true`, run `npm run build` first so `apps/web/dist` exists.
5. API health check: open `http://localhost:5000/api/health`. A healthy result reports application `Mobile Touch`, server `Online`, and database `Connected`.

The local `.env` files are required but are intentionally not documented here. Never copy their values into this record, chat, release bundle, or frontend build.

### Sharing the project safely

- **Never zip or share `.env` files** (`apps/api/.env`, `apps/web/.env`, or any `.env.*` file containing real keys). Share `.env.example` files instead so recipients fill in their own credentials.
- Use `powershell -ExecutionPolicy Bypass -File scripts/package-source.ps1` from the project root to create a clean source `.zip`. It automatically excludes `.env*`, `node_modules`, `dist`, `backups`, and `.git`.
- If a secret key (such as `SUPABASE_SECRET_KEY`) is ever shared outside the project, rotate it immediately in the Supabase dashboard, disable the old key, and update `apps/api/.env`.

Environment variable names found in source:

- API: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, optional `PORT`; `DATABASE_URL` and `DATABASE_SSL` are read by `apps/api/db.js`.
- Web: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, optional `VITE_API_URL` (defaults to `http://localhost:5000`).

### Build and checks

- Web production build: from `H:\Mobile Touch\apps\web`, run `npm.cmd run build` (`tsc -b && vite build`). A build supplied by the owner earlier succeeded, with Vite warning that the main JS chunk exceeded 500 kB. This is a bundle-size warning, not a reported build failure.
- `npm test` is not a real test suite: package scripts currently print “no test specified” and exit with failure. Do not present it as a passing test suite.
- No test invoice or test sale is needed for code changes. Do not make one as a convenience check.

## 3. Authentication and access

- Supabase Auth holds login sessions. The web app checks `profiles` and `is_active` before showing the application.
- Owner/admin login uses email and Supabase Auth. Staff login uses a 10-digit mobile number and `/api/staff/login`.
- Known roles: `owner`, `admin`, `staff`.
- Staff is routed to Billing and sees the Billing menu only. Admin does not see Staff & Users or Accounting. Owner sees all current modules, including Accounting.
- Branch assignment in `profiles.branch_id` limits staff/admin branch access. Continue enforcing permissions in API code and RLS; hiding a menu alone is not authorization.
- API modules using service credentials must authenticate the bearer token and check the caller’s role/branch before any write.

## 4. Web modules and source map

All app-facing interface text is English. Chat communication with the owner is Roman Hindi/Hinglish. Keep those two language preferences separate.

| Module | Main source | Current purpose |
| --- | --- | --- |
| Login | `apps/web/src/Auth.tsx`, `Auth.css` | Owner/admin email login; staff mobile login. Credit currently says “Designed & Developed by Osama Rehman”. |
| Shell/navigation | `App.tsx`, `App.css` | Role-aware sidebar and page switching. Footer says “Designed by Osama Rehman”; app version shown as 1.0, India. |
| Dashboard | `Dashboard.tsx` | Live totals/recent billing activity; figures must come from current records, never demo rows. |
| Billing | `Billing.tsx`, `Billing.css` | Branch-aware product search, customer lookup, stock, cart, discount/GST, warranty/serial capture, database save, and print invoice. Currency labels use HTML entities to avoid rupee mojibake. |
| Products | `Products.tsx`, `Products.css` | Product/category catalogue and branch stock visibility. |
| Inventory & Stock | `Inventory.tsx` | Branch inventory, adjustments, audit history, branch transfers, Excel bulk stock upload/preview. |
| Purchases | `Purchases.tsx`, `Purchases.css` | Supplier purchase entry, stock receipt, purchase history/number. “Other (Not Registered)” remains supported and captures supplier name. |
| Customers | `Customers.tsx` | Customer records and search/updates. |
| Suppliers | `Suppliers.tsx`, `Suppliers.css` | Supplier records and maintenance. |
| Expenses | `Expenses.tsx` | Branch-scoped expense records and date/category history. |
| Sales Reports | `SalesReports.tsx` | Bill history, completed/cancelled states and cancel controls. |
| Accounting | `Accounting.tsx`, `Accounting.css`, `accountingExport.ts` | Owner-only branch/date accounting summary; Excel and print/PDF output. |
| Staff & Users | `StaffUsers.tsx` | Owner/admin staff account management (menu restricted by role). |
| Settings | `Settings.tsx`, `Modules.css` | Account name/password, branch contact/tax fields, logo, invoice settings and social profiles. |

`Billing.backup.tsx`, `inventory.js.before-recovery.bak`, and `index.js.before-entry-recovery.bak` are recovery copies, not the active source. Do not restore them over the active files without comparing and getting explicit direction.

## 5. API route map

API mount points are registered in `apps/api/index.js`; route logic is under `apps/api/routes/`.

| Prefix | Route file | Main operations |
| --- | --- | --- |
| `/api/staff` | `staff.js` | Staff login, list/create/edit/status changes. |
| `/api/sales` | `sales.js` | List bills, create sale, cancel sale. Sale and stock writes use database RPCs. |
| `/api/purchases` | `purchases.js` | Record supplier purchase; stock transaction uses database RPC. |
| `/api/products` | `products.js` | List/create/edit products and categories. |
| `/api/inventory` | `inventory.js` | Availability, inventory, transfer branches, adjustment history, bulk preview/apply, stock adjustment, initiate/receive/cancel transfer, transfer history. |
| `/api/customers` | `customers.js` | List, lookup, create, edit customers. |
| `/api/suppliers` | `suppliers.js` | List/create/edit suppliers (owner/admin guard). |
| `/api/expenses` | `expenses.js` | List and create expenses. |
| `/api/settings` | `settings.js` | Read settings; update current account name; update branch and invoice settings. |
| `/api/accounting` | `accounting.js` | Read accounting report. |
| `/api/health` | `index.js` | Read-only API/database health check. |

Root `/` is a simple API-running response. Unknown API paths return 404. Keep database transactions in existing, reviewed RPCs where a sale, purchase, stock, or audit write must stay atomic.

## 6. Data model and safety facts

The code uses these Supabase tables (names observed in active route source):

- Identity/permissions: `profiles`, `branches`.
- Catalogue/stock: `products`, `categories`, `branch_stock`.
- Sales: `sales` plus database-managed sale items/transaction functions.
- Buying/parties: `purchases`, `suppliers`, `customers`.
- Finance/traceability: `expenses`, `expense_categories`, `audit_logs`.
- Inter-branch movement: `stock_transfers`, `stock_transfer_items`.

This is a code-derived map, not a replacement for a complete Supabase schema export. The base schema/RLS definitions are not stored as a complete SQL snapshot in this folder. Inspect current migrations and existing database schema before a new database change; do not invent columns or assume a fresh database.

Known columns added by project migrations:

- `purchases.supplier_name` stores an unregistered supplier’s entered name.
- `branches.invoice_settings` stores per-branch print settings, defaulting to A5, invoice heading/subtitle, logo/GST/warranty visibility and footer.
- `branches.social_media` already existed and is used for editable WhatsApp, Instagram and Facebook invoice details.

Product purchase cost is not linked to each sold item. Therefore the existing Accounting “Profit / Loss” is **completed sales minus recorded expenses**, before product cost/COGS. Never call that actual net profit. Once the project introduces recorded costs linked to sold stock, accounting formula and exports must be updated together.

## 7. Business modules and rules

### Billing and invoices

- Invoice number is database-generated/returned after the sale is saved; the UI expects an `MT-...` invoice number before print.
- Billing validates available stock and captures optional warranty serial numbers.
- Print uses the current branch’s name, address/phone, optional GSTIN/logo, invoice heading, A5/A4 choice, footer, and social details.
- Current layout places branch address/phone beneath the branch name above the blue divider; invoice number is followed by branch code; Bill To is left and Billed by is right. Cashier is the signed-in profile’s `full_name`.
- Warranty text is neutral: covered items follow applicable product/manufacturer terms; keep invoice for claims; products sold without warranty have no warranty coverage. Do not invent duration, exclusions, or shop policy without owner confirmation.
- If changing invoice flow, preserve the order: validate -> save to API/database -> use returned invoice number -> print. A failure after save must not prompt a blind second sale; check bill history first.

### Stock and bulk Excel

- Stock is branch-wise (`branch_stock`), not a single global quantity.
- Bulk flow offers a downloadable spreadsheet, parses/validates rows, shows a preview, then calls API preview/apply. The database function processes a bounded batch (1–500 rows) in one transaction and retains existing per-product validation/audit logic.
- Never apply an Excel upload during code documentation or testing without explicit owner authorization; it changes real inventory.
- Individual adjustments and transfers are auditable; keep their existing RPC/validation flow.

### Purchases and supplier handling

- Registered supplier is referenced by ID. “Other (Not Registered)” remains available and records the typed supplier name in `purchases.supplier_name`; do not remove this option or silently send `null` without its name.
- Purchase number is auto-generated. Purchase receipt and stock movement should remain atomic.
- A purchase cost is not yet reliably linked to the exact product units later sold; do not infer COGS from purchase totals.

### Accounting

- Owner-only navigation. Date range and branch filter can summarize one or all branches.
- Includes completed sales, recorded expenses, completed/cancelled bill counts, branch summary and expense categories; exports to Excel and printable/PDF report.
- Current formula: `completed sales - recorded expenses`. Product acquisition cost is excluded, and UI/export already explain this limitation.
- ITR/tax return reporting was explicitly deferred by the owner. Do not add tax/ITR filing features unless requested.

### Settings

- Account full name and password are managed separately from branch invoice details.
- Branch settings include name, phone, GSTIN, address, logo, A5/A4, heading/subtitle/footer, display switches for logo/GST/warranty, and editable WhatsApp/Instagram/Facebook text.
- Logo is currently accepted as PNG/JPEG/WebP up to 750 KB and stored in `branches.logo_url` (data URL or HTTPS URL). Keep API payload limits and logo validation aligned; do not move to storage without planning migrations and existing-logo compatibility.

## 8. SQL migrations

Project migration files are in `apps/api/migrations/`, ordered by their timestamp prefix. They are additive/current-state changes and may already be applied remotely; check migration history before applying again.

1. `20261211022121_bulk_stock_excel_upload.sql` — adds `bulk_adjust_branch_stock(...)`, invokes the existing adjustment routine per row inside one transaction, bounds rows at 500, revokes public/anon/authenticated execution and grants service role.
2. `20261211024124_unregistered_supplier_name.sql` — adds `purchases.supplier_name` and a wrapper purchase RPC that preserves the entered unregistered name while retaining transaction and audit behavior.
3. `20261211025327_invoice_print_settings.sql` — adds branch JSONB invoice settings with A5 defaults.

Use additive, idempotent migrations where possible. Never drop/reset/seed live business tables to make a feature work. Explain any required migration and its impact before applying it; a user-approved code change does not automatically authorize destructive data operations.

### Migration deployment checklist

1. Back up the database before applying any migration.
2. Apply the migrations after closing time when no counters are billing, in this exact order:
   1. `20261212030500_security_lockdown_gst_and_cancel.sql`
   2. `20261212033500_sales_unique_invoice_per_branch.sql`
   3. `20261212034000_sales_gst_rate_column.sql`
3. Restart the API immediately so code and database signatures stay in sync.
4. Verify with one real bill with GST on and one with GST off (and confirm the printed invoice matches the saved server totals).

## 9. Current known gaps / pending work

- No supported automated test suite is configured. Owner has said that routine project testing has already been performed; do not create a test sale to verify print changes.
- The previous owner-provided web build completed successfully with only the >500 kB bundle warning. Later invoice/layout changes have not been built in this record.
- Accounting does not include actual stock purchase cost/COGS; cost tracking and sale-to-stock cost linkage remain future work.
- ITR reporting is deferred.
- No one-click client updater/installer currently exists. The project currently runs as a browser/Vite app plus a Node API; it is not an Electron/MSIX/Windows installer product. The update requirement is documented in the next section, not yet implemented.
- The existing web README is still the stock Vite template and is not the authoritative project guide; this master record is the project-specific handover.
- **Open question (invoice numbering):** Currently `generate_branch_invoice_number` generates `MT-0001` per branch. If branches share one GSTIN, we may need the branch code in the invoice number (e.g. `MT-BR1-0001`) and a new series each financial year starting 1 April.

## 10. V2.0 one-file update requirement (future implementation)

### Desired client experience

After an updater is built once, the owner should be able to provide a versioned Windows update package (for example `MobileTouch-Update-v2.0.exe`). The client runs it and updates the installed app without losing business data or settings. Future releases should package changes; they should not require rewriting the entire application.

### Current reality

This is a requirement/blueprint only. No updater, release manifest, code-signing process, installer, or auto-update endpoint was found in the project source. Because the UI is currently a browser app and the API is run separately with Node, the exact package depends on how the client app is installed/hosted. Confirm whether each client has a Windows-local install or accesses a hosted website before implementing it.

### Safe updater design to implement

1. Build a small, signed Windows updater/installer once (likely a desktop wrapper or controlled installer). It reads the installed version and a signed release manifest.
2. A release package contains only versioned application files (`web/dist`, API application code/dependencies or a managed API runtime), manifest/checksums, and explicitly ordered additive migrations. It contains no `.env`, credentials, customer data, sales, stock, audit history, or live database dump.
3. Before changing files, verify the release signature/hash, confirm available disk space, stop only this app’s own processes, and make a restorable backup of local configuration and any local-only assets. Keep Supabase business data in Supabase; take a database backup before schema migration when the deployment supports it.
4. Stage the new version next to the current install. Apply migrations through a migration ledger so each migration runs once. Migrations must be additive/backwards-compatible; never auto-drop columns, reset tables, reseed products, or replace tenant data.
5. Switch to the staged app atomically, start it, and check API health plus a read-only app health screen. If startup/health fails, restore the previous application files and keep the database untouched where possible. Prefer forward-fix database migrations; restoring a database backup is a deliberate recovery action, not a silent automatic step.
6. Display version, completion/failure, backup location, and rollback outcome to the client. Keep the prior app version until success is confirmed.
7. Only after this installer/release process is implemented and tested using a disposable staging copy can future v2+ releases be delivered as one client-run package.

**Non-negotiable update invariant:** application updates replace application code; they do not replace live data. Backups, migration history, role checks, and rollback instructions are part of every release. Never claim “data-loss-proof” without a verified backup/restore and failure-recovery exercise.

## 11. Working protocol for future changes

1. Read this file and the active source files named above. Do not ask again for schemas/code/results already present here.
2. Work only inside `H:\Mobile Touch` unless the owner explicitly changes that boundary.
3. Confirm the requested screen/behavior; continue independent read-only inspection while waiting for genuinely missing business rules.
4. Preserve real records. Do not run test sales, purchases, bulk stock changes, or destructive SQL without explicit approval.
5. Keep all app UI in English. Talk to the owner in Roman Hindi/Hinglish unless they ask otherwise.
6. If touching database schema, add a reviewed migration, check whether it is already applied, and document the result. Never put secrets in source or this record.
7. Do not claim tests/build/print validation unless actually run. For changes needing visual validation, ask the owner to view the page or provide a screenshot rather than creating real transactions.
8. Append a dated entry to the work log below for each meaningful change. Do not rewrite or erase previous entries; append a correction/addendum if a previous note becomes outdated.

## 12. Append-only work log

### 2026-12-11 — Master handover consolidated

- Recorded the existing React/Vite + Express + Supabase architecture, modules, route map, environment variable names (not values), migrations, permissions, and known accounting limitations from the local project and available project conversation.
- Documented bulk Excel stock, unregistered supplier name, and branch invoice settings migration history.
- Recorded owner decisions: keep “Other (Not Registered)”; accounting currently shows sales minus recorded expenses until product cost can be linked; ITR is deferred; keep app-facing text English; update branding credit to Osama Rehman.
- Captured recent invoice behavior: branch address above divider, branch code under invoice number, Bill To left/Billed by right, social details editable, neutral warranty/no-warranty notes, and rupee encoding correction.
- Specified a future one-file Windows update package with signature validation, backup, staged file replacement, additive migrations, health check and rollback. This updater is not yet implemented.
- No sale, purchase, stock update, customer record, or other business transaction was created or modified while preparing this record.

---

**For every later session:** check code against this handover, then add the newest dated note at the end of the work log.

### 2026-12-11 — Reset request, test readiness and security review

- Owner requested an owner-only reset control with strong accidental-use protection; cleanup of all invoices/customer details and test product(s); removal of one named staff account; full testing/security review; a central hosted setup for three branches on separate Wi-Fi networks; and a future one-package update process.
- Read-only production preview only: 3 branches, 9 sales/invoice rows (2 completed totalling ₹598 and 7 cancelled), 3 customer rows, one product `TEST-7E603FEE` with stock 2 in BR-001 and 1 in BR-002, 2 stock-transfer records, 0 purchase rows, 0 expense rows and 36 audit rows. No production rows were deleted or changed. The product has transfer references; customer audit events contain personal fields; hard deletion must account for linked history and privacy. A staff phone-number clarification is pending because the latest requested number did not match the existing active test-staff profile exactly.
- Web build run: passed; 83 modules transformed; main JS chunk 609.76 kB and Vite reported its >500 kB size warning.
- Web lint run: failed with 18 errors and 8 warnings in existing files (`App.tsx`, billing, customers, expenses, inventory, products, sales reports, settings, staff, suppliers, accounting export and stock Excel). There is no configured automated test suite; package test scripts are placeholders.
- Full `npm audit`: 0 dependency vulnerabilities reported. This covers dependency advisories only, not application penetration testing.
- Supabase security scan reported leaked-password protection disabled and two authenticated-executable `SECURITY DEFINER` helper functions (`current_user_branch_id()` and `current_user_role()`). Static API review found unrestricted `cors()` and no staff-login rate limiter. These require remediation/review before client production rollout; function privileges need usage review before changing because they may support RLS.
- Owner selected central hosted access for the three branches on separate networks. Current web default `VITE_API_URL` is localhost, so a production public HTTPS API endpoint and matching CORS allowlist are required.
- Supabase staging branch was not created. Current quoted compute rate is USD $0.01344/hour, with possible additional disk/egress usage; owner asked for a plan before staging creation. Use fake data only, keep the branch only for the test window, and delete it afterward to stop compute cost.
- Pending owner decisions before destructive cleanup/reset code: exact staff account/action, whether the test product is deactivated or hard-deleted with linked transfer history, and whether the reset button preserves branches/accounts/audit metadata or clears them. The assistant has not run any destructive SQL, reset, test sale, or second-device test.

### 2026-12-11 — Proposed staging test matrix (not yet run)

Run these only against an isolated staging database with synthetic records. Use the same staging URL from the current computer and a second computer on a different Wi-Fi connection. Record pass/fail, screenshot or request evidence, and app version for each case.

1. Owner login succeeds; invalid password fails without exposing account details.
2. Admin login succeeds and remains restricted to its assigned branch.
3. Staff login succeeds; staff cannot open owner/admin modules or another branch.
4. Owner can view all branches; selected branch filters update the dashboard/operational screens correctly.
5. Product lookup by name/code/barcode works; inactive product cannot be sold.
6. Attempted sale beyond available branch stock is rejected without changing stock or creating a bill.
7. Registered-supplier purchase saves once and updates stock/audit consistently.
8. “Other (Not Registered)” purchase retains the typed supplier name and updates stock.
9. Bulk Excel template downloads; invalid rows fail preview; valid preview is accurate; apply changes only the selected staging branch.
10. Branch stock transfer initiates, receives/cancels correctly, and updates both branches once.
11. Cash sale produces one database invoice number; subtotal, discount, GST and total match; print uses selected branch details and settings.
12. Bill cancellation updates status, stock and audit once; repeated cancellation does not double-adjust.
13. Customer lookup/registration and duplicate-mobile validation behave correctly; no customer data leaks across unauthorized access.
14. Expense create/filter and Accounting date/branch summaries match the synthetic transactions; Excel/PDF exports match the on-screen report.
15. Reset safeguards: non-owner is denied; wrong phrase/cancel leaves staging unchanged; confirmed owner reset clears only the approved scope, preserves approved branch/accounts/config, and logs the reset outcome.

After the updater is implemented, separately test valid package installation, signature/hash rejection, backup creation, migration-once behavior, health-check failure and rollback. Do not call the release ready based only on the manual business-flow matrix.

### 2026-12-11 — Reset safeguards implementation and validation

- Owner approved the actual staff target `9044522995` for deactivation while retaining linked history; hard deletion of the only test product and its linked stock-transfer records; and a reset scope that clears invoices/sale items, customers, products/stock, purchases, expenses and transfers while retaining branches, accounts/settings and audit event metadata and redacting customer PII. The earlier mismatching number `90445522995` is not the selected account.
- Added `apps/api/migrations/20261211040200_owner_business_data_reset.sql`, defining a transaction-scoped reset routine. It checks the actor is an active Owner, redacts prior audit record identifiers/details, deletes business rows in dependency order, retains branches/profiles/settings/categories/invoice sequences and writes a reset summary audit event. Migration has **not** been applied to production or staging.
- Added `POST /api/reset/business-data`, which verifies the bearer session and active Owner profile server-side, requires the exact phrase `RESET ALL BUSINESS DATA`, and calls the reset routine through Supabase RPC. Registered it under `/api/reset`.
- Added an English Owner-only Danger Zone to Settings with a scope warning, backup reminder, two-step typed confirmation, disabled-until-exact-match control, and returned deletion counts. It does not expose reset controls to admin/staff.
- Validation: API `node --check` passed for `routes/reset.js` and `index.js`. Web `npm.cmd run build` passed (83 modules); output JS is 612.69 kB and Vite reports the existing >500 kB chunk warning. No API/database functional call or business data mutation was made by these local checks.
- Staging remains uncreated pending the Owner's decision on the quoted usage-based compute/egress cost. The app is not ready to claim reset functionality operational until this migration is reviewed/applied in the chosen deployment and verified on synthetic staging data.
- The separately approved production cleanup (all invoices and customers, the single test product plus linked transfers, and deactivation of `9044522995`) has not yet been executed. Preserve branches, other accounts, suppliers, expenses, and audit event rows. Do not substitute a production reset for this targeted cleanup.

### 2026-12-11 — Approved production test-data cleanup completed

- Before the change, a fresh database preview confirmed exactly 9 sales/sale items, 3 customers, the one test product `TEST-7E603FEE`, no purchase-item references to that product, and the active staff profile `9044522995`. All 9 bills included 2 completed sales totaling ₹598 and 7 cancelled bills. The product was linked to two one-item transfers; no other product was included in either transfer.
- In one guarded database transaction, deactivated staff account `9044522995`; removed all 9 sale rows and 9 sale items; removed all 3 customer rows; removed the one test product, its two branch-stock rows and its two linked transfer items/transfers. The transaction would abort if the preview counts/dependencies had changed or if a linked transfer included another product.
- Preserved all three branches, all account profiles, all 36 audit-log rows, suppliers, purchase/expense tables and application settings. Redacted prior business event details/record IDs in 28 audit events while retaining event metadata (action, table, branch/user attribution and timestamp). `9044522995` is inactive, not deleted.
- Post-cleanup read-only verification: sales 0; sale items 0; customers 0; products 0; branch stock 0; stock transfers/items 0; branches 3; purchases 0; expenses 0; audit logs 36; target staff inactive. No test sale or other business transaction was created.
- Follow-up web build passed (83 modules; JS chunk 612.69 kB, Vite >500 kB warning); API syntax checks passed. Lint still fails with 18 errors and 8 warnings across existing modules (including Settings' existing effect rule finding); this is not a clean lint result. No automated test suite is configured.
- Temporary staging remains uncreated pending explicit cost approval. The Owner-only reset button and SQL migration exist locally but are not installed in production; it must first be validated with synthetic staging data. Do not use the live reset feature on the cleaned production project as a test.

### 2026-12-11 — Local central-server preparation

- Owner selected a no-cloud-data layout: one central PC stores the database/files locally; the other two branch PCs use the app over a private VPN. The central PC may be shut down when all branches are closed; it must stay on whenever another branch needs the app. No paid project or paid VPN was created.
- Added `docs/LOCAL_CENTRAL_SERVER_PLAN.md` with the target layout, uptime/shutdown behavior, VPN and ISP checks, backup requirements, ordered migration gates and the current schema limitation. Supabase's current self-host guide calls for Docker and lists 4 GB RAM, 2 CPU cores and 40 GB SSD as minimums (8 GB/80 GB recommended); verify the chosen PC before installation.
- Added `apps/web/src/lib/api.ts`; active web screens now use a configurable API origin, defaulting to the same browser host on port 5000. Supabase URL/key remain configuration values, so they can later point at the local self-hosted endpoint. No credentials were placed in source.
- API CORS now accepts only configured `CORS_ORIGINS` in production (local Vite origins in development). API can serve the built web app when `SERVE_WEB=true`, enabling a single central web/API host.
- Added placeholder-only `.env.example` files for the web and API. No actual `.env` values were read into output or changed.
- Validation: web build passed (84 modules; JS chunk 612.18 kB with the existing >500 kB warning); API syntax checks passed; active source scan found no `localhost:5000` references except the recovery-only Billing backup. No database schema/data migration, Docker installation, VPN/router change, or second-system test has occurred.
- Important remaining work: the repository still lacks a complete base database schema snapshot and a reproducible local self-host stack. The current additive feature migrations alone cannot create an empty working self-hosted instance or safely transfer retained accounts/settings/audit metadata. Identify the central PC, verify network/VPN reachability without new fees, recover a complete schema/backup, and test/restore synthetic data before any live data migration.

### 2026-12-11 — Central host selected

- Owner selected the **Branch 1 (BR-001) PC** as the central host for the local database, API and browser app. Branch 2 and Branch 3 will connect through the private VPN.
- No changes have been made to router/VPN, Windows services, Docker, current production database hosting or the live project environment. Next prerequisite is verifying the BR-001 PC hardware and Windows/Docker readiness before installing a local stack.

### 2026-12-11 — BR-001 host capacity check

- Owner reports BR-001 PC has 8 GB RAM and 80 GB or more free on C:. This meets the current Supabase self-hosting guide's recommended RAM/disk figures (CPU count and Windows/Docker readiness still need checking).
- Active app source has no Supabase Storage bucket calls. Logos are stored as data URLs in branch settings. Routes use Supabase JS; the `apps/api/db.js` PostgreSQL pool helper is currently unused, so changing its connection string alone would not migrate the app.
- No Docker installation, router/VPN change or database copy has been performed. Next step: check whether Docker Desktop is already installed; confirm exact Windows edition/version and CPU/virtualization readiness before installation.

### 2026-12-11 — Development PC and client host separated

- Owner clarified the current machine is for building/testing only; the client systems, including the future BR-001 central host, are not present here. Correct the earlier BR-001 host capacity note: 8 GB RAM and 80 GB+ C: free space describe the development PC only. Actual BR-001 hardware specs remain unknown.
- Docker Desktop licensing question answered from current Docker terms: it is free for small businesses with both fewer than 250 employees and under USD $10 million annual revenue. Owner confirmed both conditions. No Docker software was installed.
- Docker Desktop is needed on the future BR-001 server to host the local Supabase stack. It is needed on this development PC only for full local DB/Auth integration testing; web/API builds alone do not require it. Branch 2 and 3 client PCs need only browser/VPN access, not Docker.
- Because no client systems/network are available here, the separate-Wi-Fi/three-branch acceptance test must happen when those systems are present. Do not claim that cross-network testing has passed before then.

### 2026-12-11 — Correction: client PC specifications

- Owner clarified the reported 8 GB RAM and 80 GB+ free space are for the client PCs, not the development PC. Confirm the exact BR-001 central host's specifications when that machine is available; development PC capacity remains unknown.
- Owner asked whether the client app can run without a separate utility such as Docker Desktop. Docker Desktop is only the proposed central server runtime, not something Branch 2/3 users need. Keep a no-extra-app client experience as a requirement; compare a Docker-based central installer with a native Windows-service installer before choosing.

### 2026-12-11 — Owner chose native Windows Services installer

- Owner explicitly chose a Windows Services installer because client ease is the priority. Implementation target is now a native PostgreSQL service plus Mobile Touch Express/API service on the BR-001 central PC; Docker Desktop is not the deployment target.
- Branch 2/3 computers use the browser and VPN only. If VPN terminates on branch routers, they need no VPN client app; otherwise a VPN client will be required on each remote PC.
- This choice requires a significant app architecture migration: current API routes use Supabase JS query/RPC/Auth, while the web app uses Supabase Auth/session directly. Move these behind the local API/PostgreSQL before producing an installer.
- No production database, accounts, router settings, Windows services, or client systems were changed. No client cross-Wi-Fi tests can be marked complete until the client devices are physically available.

### 2026-12-11 — Native migration reference snapshots captured

- Read only (no business rows): the current Supabase public schema inventory contains 18 tables/views, 70 constraints, 15 RLS policies, 3 triggers and 15 public functions.
- Saved `docs/reference/legacy_supabase_public_schema_2026-12-11.json` (columns, types/defaults, constraints, policies, triggers and view definition) and `docs/reference/legacy_supabase_functions_2026-12-11.sql` (function definitions) inside this project as migration references. These are not live migrations and must not be applied directly to the native database without reviewing the auth/RLS dependencies.
- Read only the `auth.users` table definition, not its records; it contains `encrypted_password`. This confirms password hashes can potentially be migrated through an authorized secure database backup, while current active sessions/tokens should be re-created after cutover. No password values, customer data or invoices were exported.
- Next implementation work: design a local user/session store that preserves existing user IDs/password hashes where safely exportable, replace direct Supabase Auth and query-builder dependencies, port transactional functions to local PostgreSQL, and build an installer that registers PostgreSQL/API as Windows services. Do not migrate production data until the complete backup/import plan and restore verification exist.
- Added a dedicated authentication migration section to `docs/LOCAL_CENTRAL_SERVER_PLAN.md`: preserve UUID/account attribution, validate and securely import password hashes only if compatible, invalidate old sessions at cutover, and convert `auth.users` foreign keys and Supabase RLS helpers to local equivalents.
- Owner reiterated the top priority is an easy client installation and selected native Windows Services, no Docker. Mapped active Supabase use: API routes use Supabase query/RPC/Auth, and the browser still uses Supabase Auth plus direct table reads, so a service wrapper alone would still require Supabase and would not meet local-storage requirements.
- Added `docs/WINDOWS_INSTALLER_SPEC.md` documenting the intended single setup experience for BR-001, browser/VPN-only access for BR-002/003, backup-first non-destructive updates, rollback, and implementation/acceptance gates. This is a design specification, not a runnable installer.
- No Windows service, PostgreSQL installation, firewall/VPN/router setting, live database endpoint, or production data was changed. Client hardware, Windows version, and router/VPN details remain to be verified on the actual BR-001 host. Installer implementation begins only after moving app auth/data/transactions to local PostgreSQL and rehearsing backup/restore on synthetic data.
- Owner asked which VPN to use, whether it must be custom-built, and whether it costs money. Verified official plan terms: Tailscale Personal and ZeroTier Personal are non-commercial; their commercial plans are paid. WireGuard is free/open-source software, so evaluate it on compatible routers for site-to-site VPN and browser-only branch PCs. Whether the whole setup is free depends on current routers and ISP public-IP/CGNAT conditions. No VPN settings or accounts were changed. See `docs/WINDOWS_INSTALLER_SPEC.md`.
- Continued native migration review: API middleware and business routes validate Supabase bearer sessions and read profiles; sales/purchases/stock operations rely on Supabase RPC transactions. The browser has direct Supabase session/profile and table access in auth/app settings and screens including Dashboard, Billing, Purchases, Products and Inventory. Added a phased source map to the installer spec: native schema, local auth/session, frontend API-only access, PostgreSQL repositories/transactions, then synthetic checks and service packaging.
- Owner reports each of the three client branches uses a separate JioFiber connection. Recorded this in the VPN/installer plan: separate Wi-Fi networks can be connected through site-to-site VPN, but each line's reachability must be verified; residential IPv4 CGNAT can block inbound WireGuard. A Jio business/static-IP option may have separate availability/cost and must be confirmed with Jio. No router settings or credentials were accessed.
- Started native code conversion by adding `apps/api/migrations/native/001_local_schema.sql` with the public business table fields/constraints and local auth user/session foundations, using the saved metadata snapshots. This file has not been executed. Supabase RLS, helper functions, the report view and transaction RPCs were not copied directly; they require explicit native authorization/transaction ports. No API runtime, Supabase project or client computer was changed.
- Added a manual native PostgreSQL migration runner at `apps/api/scripts/migrate-native.js` and `npm run db:migrate:native`. It requires `NATIVE_DATABASE_URL`, rejects non-loopback hosts, records checksums and applies changes transactionally; it never runs on API startup. Added a placeholder local URL to `.env.example`. No database URL was read or contacted, and the runner/schema have not been executed.
- Local static validation: `node --check apps/api/scripts/migrate-native.js` passed and `apps/api/package.json` parsed as valid JSON. No PostgreSQL instance was contacted; SQL migration execution and application integration remain pending.
- Added `apps/api/nativeDatabase.js` as the shared loopback-only PostgreSQL connection layer. Updated the previously unused `apps/api/db.js` to require `NATIVE_DATABASE_URL` and reject non-local database hosts, then reused it from the manual migration runner. Source scan found no existing route imports of `db.js`, so current API behavior remains unchanged. No local or hosted database was contacted.
- Added five isolated unit tests in `apps/api/test/nativeDatabase.test.js` and changed the API `test` script to `node --test`. `npm.cmd test` passed all 5 checks (loopback IPv4/IPv6 accepted; public host, missing/bad URL, and missing database name rejected). These are configuration-guard tests only; API business routes, SQL execution, data migration, and service installer remain untested/incomplete.
- Added isolated local auth endpoints in `apps/api/routes/nativeAuth.js`: email/mobile login, session check/revoke, and password change. Bearer tokens are random and only SHA-256 digests are stored; 12-hour sessions and bcrypt-compatible verification/hashing use pgcrypto in local PostgreSQL. Mounted under `/api/native/auth`, without switching existing web auth or Supabase routes.
- Added `apps/api/localAuthTokens.js` and two token unit tests. `node --check` passed for the changed API files and `npm.cmd test` passed all 7 API unit tests. These tests cover URL guards/token helpers only; no database-backed auth or business API integration was run.
- Migrated Dashboard browser reads to `GET /api/dashboard`; it now loads summary and recent bills through the API. Server authorization derives the branch from the verified profile; owners retain cross-branch summary access. Today's completed sales are paginated to avoid a Supabase 1,000-row truncation. API unit tests passed (7/7); web TypeScript/Vite production build passed (84 modules) with the existing >500 kB JS chunk warning. No database query was executed by these build/unit checks and no business records changed. The endpoint remains Supabase-backed server-side until its PostgreSQL repository conversion.
- Removed Products screen's direct Supabase profile lookup; `GET /api/products` now returns the already-verified user's role along with the existing branch/product/category payload. API tests passed (7/7), and web build passed (84 modules; existing >500 kB chunk warning). The screen still uses the current Supabase session token for API authentication. No business-data operation was performed.
- Moved Billing catalog/profile reads (active products, categories, selected-branch stock, invoice branch details, and permitted branch stock) behind `GET /api/billing/catalog`. Server verifies the Supabase session and restricts staff/admin to their assigned branch; owner branch selection remains supported. Existing billing sale submission flow was not changed. `node --check` passed for API route/index, API tests passed (7/7), and web build passed (84 modules; existing >500 kB JS chunk warning). Database-backed route checks were not run and no sales/customer/stock records were changed.
- Moved Purchases product/stock/branch/profile reads to authenticated `GET /api/products` and supplier lookup to `GET /api/suppliers`; browser direct table reads were removed from `Purchases.tsx`. Inactive catalog entries remain hidden. Purchase submission flow was unchanged. API tests passed (7/7), JavaScript syntax checks passed and web build passed (84 modules; existing >500 kB warning). No database-backed route test or purchase operation was run.
- Moved App's recurring active-profile/role verification from direct browser Supabase queries to `GET /api/auth/profile`. Supabase Auth still manages the browser session, but all profile reads now go through the API. API tests passed (7/7); the first web build caught and then fixed a nullable-session TypeScript error, and the final build passed (84 modules; existing >500 kB chunk warning). No database-backed API requests or business data changes occurred.
- Added `mt1_` versioned local access tokens and shared PostgreSQL session lookup in `apps/api/nativeSessions.js`. `GET /api/dashboard` now supports both existing Supabase sessions and native local sessions; the native path reads sales totals, recent sale items/products, active products and customers from local PostgreSQL with parameterized SQL and server-side branch filtering. API syntax checks/tests passed (7/7), web build passed (84 modules; existing chunk warning). Native SQL was not executed because no local PostgreSQL instance is configured; browser login is not switched, and no business data changed.
- Extended `GET /api/auth/profile` to resolve local `mt1_` sessions from PostgreSQL while preserving its existing Supabase session handling. It can now supply the main app profile after native login is later enabled; no frontend auth switch has occurred.
- Added native-session support to `GET /api/billing/catalog`. The local path reads active products, categories, selected/all permitted branch stock, and invoice settings from local PostgreSQL using parameterized queries; owner/admin/staff branch restrictions are enforced from the stored profile. Supabase path remains as-is. No database-backed execution or billing action was performed.
- Added native local-PostgreSQL read paths for products catalog, product categories, and suppliers. Products branch visibility follows owner/admin role; supplier access is owner/admin only. Existing Supabase-token paths are retained; product/category mutations and supplier writes are not native yet. No local SQL query was run.
- Owner confirms the development PC also uses JioFiber. Recorded it as a development reference, not evidence that the three separate client-site links can reach each other. Keep software host address configurable and app networking independent of ISP; real VPN acceptance remains for the client routers.

---

### 2026-12-12 — Phases 1–4 Security, Code Quality, Tests & Improvements Summary

#### 1. Summary of Changes (Phases 1–4)

- **Phase 1 — Security:**
  - Enabled RLS on all public tables, revoked `PUBLIC` / `anon` / `authenticated` write grants, locked `SECURITY DEFINER` and `p_user_id`/`p_actor_user_id` functions to `service_role` (leaving `current_user_role()` and `current_user_branch_id()` callable by `authenticated` for RLS).
  - Updated `create_sale_transaction` to calculate GST server-side from `p_gst_rate` (`0–100`) on `(subtotal - discount)` rounded to 2 decimals.
  - Restricted `cancel_sale_transaction` and `POST /api/sales/:saleId/cancel` to `owner` and branch-scoped `admin` (removed cancel option for `staff`).
  - Added `helmet({ contentSecurityPolicy: false })`, UUID param validation (`apps/api/middleware/validateUuid.js`), and in-memory login rate limiting (`apps/api/middleware/rateLimit.js`: 10 attempts / 15 min per IP + mobile; requires `app.set('trust proxy', 1)` if ever behind a reverse proxy).
  - Added `scripts/package-source.ps1` (`npm run package:source`) to share source archives without `.env*`, `node_modules`, `dist`, `backups`, or `.git`. Never zip `.env` files; use `.env.example` instead.
- **Phase 2 — Code Quality:**
  - Added shared `authenticate({ roles, allowNative })` middleware (`apps/api/middleware/authMiddleware.js`; `allowNative: true` only on `billing`, `dashboard`, `products`, `profile`, and `suppliers` GET until Phase 4 native migration resumes).
  - Standardized all API responses to `{ success, message, data }` (`apps/api/utils/apiResponse.js`) and sanitized raw database error messages (`safeBusinessErrorMessage`).
  - Added Zod request validation (`apps/api/middleware/validateBody.js`, `apps/api/validation/schemas.js`) across all POST/PUT routes.
  - Cleaned up root `package.json` workspace scripts (`dev:api`, `dev:web`, `build`, `lint`, `test`, `package:source`, `backup:db`), removed obsolete backup/test files, ensured `dist/` is in `.gitignore`, and split `Billing.tsx` and `Inventory.tsx` into modular components/helpers with `apps/web/src/lib/api.ts`.
  - Lazy-loaded all web module screens in `App.tsx` with `React.lazy` / `Suspense`, fixing the >500 kB Vite chunk warning, and resolved all ESLint / TypeScript errors.
  - **Note for `SERVE_WEB=true`:** Always run `npm run build` before starting the API with `SERVE_WEB=true`.
- **Phase 3 — Automated Tests:**
  - Added API unit and mocked-integration tests (`apps/api/test/*.test.js`), web pure-function tests (`billingMath.test.ts`, `accountingExport.test.ts`), and an isolated PostgreSQL test script (`apps/api/test/sql/test_db_functions.sql` — run ONLY on a separate test/local DB, never live).
- **Phase 4 — Improvements Built:**
  - **Unique invoice numbers:** Added `UNIQUE (branch_id, invoice_number)` constraint and clear `409` duplicate handling in `routes/sales.js`. Updated `docs/LOCAL_CENTRAL_SERVER_PLAN.md` with the native route coverage table (native migration and partial returns remain on hold).
  - **Invoice Re-print & `sales.gst_rate`:** Added `GET /api/sales/:saleId/invoice` (read-only), `POST /api/sales/:saleId/reprint` (writes `invoice_reprinted` audit log), `DUPLICATE COPY` + `CANCELLED` invoice banners, saved `selling_price`/`line_total`/`gst_rate` display (null-safe for old bills), and Today's Recent Bills in `Billing.tsx`. Added `apps/api/utils/businessTime.js` (`BUSINESS_TIMEZONE`, default `Asia/Kolkata`) for day boundaries across `sales.js`, `dashboard.js`, `accounting.js`, `cashClosings.js`, and `auditLogs.js`.
  - **Low-stock alerts:** Branch-scoped low-stock & out-of-stock (`quantity <= 0` vs `0 < quantity <= low_stock_level`) on Dashboard (with `branch_name` for owner) and Inventory.
  - **Payment Methods & End-of-Day Cash Closing:** Added shared lowercase constants (`apps/api/constants/paymentMethods.js`, `apps/web/src/constants/paymentMethods.ts`), required Payment Method selector in Billing (`cash`, `upi`, `card`, `other`), payment method display on invoices/reprints/Sales Reports, required `payment_method` on new Expenses (`cash`, `upi`, `card`, `bank`, `other`), and `CashClosing.tsx` + `/api/cash-closings` (1 per branch per business day, future-date block, earlier-unclosed-days warning, unknown-method expenses list, variance-note enforcement, owner-only audited edit, and closed-day expense lock for non-owners).
  - **Owner-only Audit Log Viewer:** Read-only `GET /api/audit-logs` (paginated, default 50, max 200, newest first) and `AuditLogs.tsx` with date, branch, user, and action filters.
  - **Database Backup & Restore:** Added `scripts/backup-db.ps1` and `docs/LOCAL_BACKUP_RESTORE.md` supporting Supabase (`DATABASE_URL` session pooler/direct, not transaction pooler) and local Postgres (`NATIVE_DATABASE_URL`), `pg_dump` version check, custom-format dumps + `.sha256`, optional 7-Zip AES-256 encryption, 30-day pattern-scoped retention, safe restore-to-new-DB guide, and Task Scheduler documentation.

#### 2. Database Migrations (Apply in Exact Order)

1. `apps/api/migrations/20261212030500_security_lockdown_gst_and_cancel.sql` — RLS lockdown, function `EXECUTE` revokes, server-side GST rate, owner/admin-only cancel.
2. `apps/api/migrations/20261212033500_sales_unique_invoice_per_branch.sql` — `UNIQUE (branch_id, invoice_number)` on `sales`.
3. `apps/api/migrations/20261212034000_sales_gst_rate_column.sql` — nullable `sales.gst_rate` column and updated `create_sale_transaction`.
4. `apps/api/migrations/20261212040000_payment_methods_and_cash_closings.sql` — `sales.payment_method` `NOT NULL` + `CHECK`, nullable `expenses.payment_method` + `CHECK`, and `public.cash_closings` table + RLS.

#### 3. Environment Variables (Names Only — Never Commit Values)

- **API (`apps/api/.env`):** `PORT`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CORS_ORIGINS`, `SERVE_WEB`, `BUSINESS_TIMEZONE` (default `Asia/Kolkata`), `DATABASE_URL` (for `pg_dump` backups via Supabase session pooler/direct), `NATIVE_DATABASE_URL` (future local server), `BACKUP_ARCHIVE_PASSWORD` (for 7-Zip AES-256 encrypted backups).
- **Web (`apps/web/.env`):** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL`.

#### 4. How to Run Tests, Lint & Build

```powershell
# Run all API (node --test) and Web unit tests
npm.cmd test

# Run ESLint in apps/web
npm.cmd run lint

# Type-check and build apps/web
npm.cmd run build
```

- Database function SQL tests (`apps/api/test/sql/test_db_functions.sql`) must be run **only** on a separate local/test PostgreSQL database — **never** on live Supabase.

#### 5. Open Questions & Future Decisions

1. **GST Invoice Numbering:** Currently every branch uses `MT-0001`. If all branches share one GSTIN, confirm whether to include branch code (e.g., `MT-BR1-0001`) and reset the series every financial year starting **1 April**.
2. **Split Payments:** Currently each bill records a single `payment_method` (`cash`, `upi`, `card`, `other`). Decide later if mixed/split payments (e.g., part cash + part UPI on one bill) are needed.
3. **Local Central Server Decision:** Native/local-server migration and partial sales returns / credit notes remain on hold pending the business decision on BR-001 host & JioFiber VPN setup (`docs/LOCAL_CENTRAL_SERVER_PLAN.md`).

#### 6. Owner's Manual Steps Remaining

1. **Rotate leaked Supabase secret key:** Create a new secret key in the Supabase Dashboard, disable the old key, and update `apps/api/.env`.
2. **Apply the 4 migrations in order** after closing time (back up the database first, run `20261212030500`, `20261212033500`, `20261212034000`, `20261212040000` in the Supabase SQL Editor, then run the function-privilege verification query).
3. **Restart the API** immediately after applying migrations, and test one real bill with GST on and one with GST off.
4. **Build web before `SERVE_WEB=true`:** Run `npm run build` whenever starting the API with `SERVE_WEB=true`.
5. **Backups (optional):** Follow `docs/LOCAL_BACKUP_RESTORE.md` to configure the daily Windows Task Scheduler backup job and test restoring a backup into a new empty database.

