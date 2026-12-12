# Mobile Touch — Database Backup & Restore Guide

This guide covers automated/manual PostgreSQL backups for both the current **Supabase** database and the future **Local Central Server**, safe restore verification, and Windows Task Scheduler setup.

---

## 1. Prerequisites

1. **PostgreSQL Client Tools (`pg_dump`, `pg_restore`, `psql`)** installed and on `PATH`.
   - The backup script checks `pg_dump --version` against the server version before dumping and stops if `pg_dump` is older than the server.
2. **7-Zip (`7z`)** installed and on `PATH` (required when using `-Encrypt` or `-ExternalDrivePath`).
3. **Environment variables** (set in `apps/api/.env` or system environment; never commit or print values):
   - `DATABASE_URL` — Supabase **Session Pooler** (port `5432`) or **Direct** connection string. **Do not** use the Transaction Pooler (port `6543` / `pgbouncer=true`).
   - `NATIVE_DATABASE_URL` — Local PostgreSQL connection string (when running `-Target local`).
   - `BACKUP_ARCHIVE_PASSWORD` — Strong password for 7-Zip AES-256 archive encryption (required when encrypting or copying to an external drive).

---

## 2. Running a Backup

From the repository root:

```powershell
# Standard unencrypted local backup (Supabase via DATABASE_URL)
powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1

# Encrypted backup (AES-256 via 7-Zip using BACKUP_ARCHIVE_PASSWORD)
powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1 -Encrypt

# Encrypted backup copied to an external drive
powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1 -Encrypt -ExternalDrivePath "E:\MobileTouchBackups"

# Future local PostgreSQL server backup (via NATIVE_DATABASE_URL)
powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1 -Target local -Encrypt
```

Each run:
- Creates a timestamped custom-format dump (`mobile-touch-backup-YYYYMMDD-HHmmss.dump`, or `.dump.7z` when encrypted) and a matching `.sha256` checksum file inside `backups/`.
- Deletes only files in `backups/` older than **30 days** that match the `mobile-touch-backup-YYYYMMDD-HHmmss.*` naming pattern.
- Never prints connection strings or passwords.

---

## 3. Safe Restore Procedure (Never Restore Over Live Data)

> **CRITICAL:** Never run `pg_restore` directly against the live production database. Always restore into a **NEW empty database** first, verify checksums and row counts, and only then consider switching.

### Step 1: Verify the SHA-256 Checksum

```powershell
# Compare actual file hash against the saved .sha256 file
Get-Content backups\mobile-touch-backup-YYYYMMDD-HHmmss.dump.sha256
Get-FileHash backups\mobile-touch-backup-YYYYMMDD-HHmmss.dump -Algorithm SHA256
```

If encrypted (`.dump.7z`):

```powershell
Get-Content backups\mobile-touch-backup-YYYYMMDD-HHmmss.dump.7z.sha256
Get-FileHash backups\mobile-touch-backup-YYYYMMDD-HHmmss.dump.7z -Algorithm SHA256

# Extract to a temporary folder (7-Zip will prompt for the password)
7z x backups\mobile-touch-backup-YYYYMMDD-HHmmss.dump.7z -oC:\temp\mt-restore
# Also verify the extracted .dump against the extracted .dump.sha256
Get-FileHash C:\temp\mt-restore\mobile-touch-backup-YYYYMMDD-HHmmss.dump -Algorithm SHA256
```

### Step 2: Create a NEW Empty Database and Restore

```powershell
# 1. Create a fresh empty database on your test/local PostgreSQL instance
createdb -U postgres mobile_touch_restore_verify

# 2. Restore custom-format dump into the new empty database
pg_restore --no-owner --no-acl --dbname=mobile_touch_restore_verify path\to\mobile-touch-backup-YYYYMMDD-HHmmss.dump
```

### Step 3: Verify Row Counts on Key Tables

Run this query on `mobile_touch_restore_verify` and compare against your expectations before considering any cutover:

```sql
SELECT 'branches' AS table_name, COUNT(*) AS row_count FROM public.branches
UNION ALL SELECT 'profiles', COUNT(*) FROM public.profiles
UNION ALL SELECT 'products', COUNT(*) FROM public.products
UNION ALL SELECT 'branch_stock', COUNT(*) FROM public.branch_stock
UNION ALL SELECT 'sales', COUNT(*) FROM public.sales
UNION ALL SELECT 'sale_items', COUNT(*) FROM public.sale_items
UNION ALL SELECT 'purchases', COUNT(*) FROM public.purchases
UNION ALL SELECT 'expenses', COUNT(*) FROM public.expenses
UNION ALL SELECT 'cash_closings', COUNT(*) FROM public.cash_closings
UNION ALL SELECT 'audit_logs', COUNT(*) FROM public.audit_logs;
```

---

## 4. Windows Task Scheduler Setup (Manual — Documentation Only)

Do these steps on the shop server / owner PC when ready to automate daily backups:

1. Open **Task Scheduler** (`taskschd.msc`) and click **Create Task...**.
2. **General tab:**
   - Name: `Mobile Touch Daily DB Backup`
   - Select **Run whether user is logged on or not** (and **Run with highest privileges** if needed for the backup folder).
3. **Triggers tab:**
   - Click **New...** -> **Daily** -> set time after closing (for example `23:30:00`).
4. **Actions tab:**
   - Action: **Start a program**
   - Program/script: `powershell.exe`
   - Add arguments (for encrypted local + external copy, adjust drive letter):
     ```text
     -NoProfile -ExecutionPolicy Bypass -File "C:\AIProjects\Mobile Touch\Mobile Touch\scripts\backup-db.ps1" -Encrypt
     ```
   - Start in: `C:\AIProjects\Mobile Touch\Mobile Touch`
5. **Environment:** Ensure `DATABASE_URL` (or `NATIVE_DATABASE_URL`) and `BACKUP_ARCHIVE_PASSWORD` are set in `apps/api/.env` or in the Windows account's environment variables.
6. Right-click the task -> **Run** once manually and confirm a `.dump.7z` and `.sha256` appear in `backups/`.

---

## 5. Free Automated Nightly Backup on GitHub Actions

The workflow [.github/workflows/db-backup.yml](file:///c:/AIProjects/Mobile%20Touch/Mobile%20Touch/.github/workflows/db-backup.yml) runs automatically every night at **02:00 IST** (`cron: "30 20 * * *"` UTC) and also supports a manual **Run workflow** button. It installs a `pg_dump` client matching Supabase's PostgreSQL major version, encrypts the dump with **7-Zip AES-256**, and uploads only the encrypted `.dump.7z` + `.sha256` artifact with **30-day retention**.

### Step 1: Add the Two Required Secrets in GitHub

1. Open your **private** GitHub repository → **Settings** → **Secrets and variables** → **Actions**.
2. Click **New repository secret** and add:
   - **`SUPABASE_DB_URL`**: Your Supabase **Session Pooler** (port `5432`) or **Direct** PostgreSQL connection string. **Do not** use the Transaction Pooler (port `6543`).
   - **`BACKUP_PASSWORD`**: A strong password used to encrypt the `.7z` backup with AES-256. Save this password in a safe place (you will need it to decrypt any backup).
3. Go to **Actions** → **Nightly Database Backup** → **Run workflow** to test it immediately. If anything fails, GitHub marks the run red and emails the repository owner.

### Step 2: Download and Decrypt a GitHub Actions Backup

1. In GitHub, open **Actions** → **Nightly Database Backup** → click the run you want.
2. Under **Artifacts**, download **`mobile-touch-backup-YYYYMMDD`** (this downloads a zip containing `mobile-touch-backup-YYYYMMDD.dump.7z` and `.sha256`).
3. Unzip the downloaded artifact, verify the `.7z` checksum, and decrypt with `7z`:

   ```powershell
   Get-Content mobile-touch-backup-YYYYMMDD.dump.7z.sha256
   Get-FileHash mobile-touch-backup-YYYYMMDD.dump.7z -Algorithm SHA256

   # Extract to a temporary folder (7-Zip will prompt for BACKUP_PASSWORD)
   7z x mobile-touch-backup-YYYYMMDD.dump.7z -oC:\temp\mt-restore
   ```

### Step 3: Restore into a NEW Empty Database First

**Never restore over live data.** Follow **Section 3 (Safe Restore Procedure)** above to:
1. Create a fresh empty database (`createdb -U postgres mobile_touch_restore_verify`).
2. Run `pg_restore --no-owner --no-acl --dbname=mobile_touch_restore_verify C:\temp\mt-restore\mobile-touch-backup-YYYYMMDD.dump`.
3. Verify row counts on key tables before considering any switch.

