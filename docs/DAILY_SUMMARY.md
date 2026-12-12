# Owner's Daily Summary Email

Mobile Touch can email the owner a daily per-branch summary every morning at **08:00 IST** covering **yesterday's** business activity in `BUSINESS_TIMEZONE` (`Asia/Kolkata` by default).

---

## 1. What the Email Includes (Per Active Branch)

- Completed **bills** count and **total sales** (₹)
- **Payment split** (Cash / UPI / Card)
- **Cancellations** count and refund total
- **Cash closing status** (`Submitted` + variance, or `Not Closed`)
- **Stock alerts** (Low stock count / Out of stock count)

---

## 2. Required Environment Variables (in Render Dashboard)

| Variable | Description |
|---|---|
| `CRON_SECRET` | Random secret string (e.g. 32+ random characters) used by GitHub Actions to authenticate `POST /api/reports/daily-summary` |
| `EMAIL_API_KEY` | API key from **Resend** (`re_...`) or **Brevo** (`xkeysib-...`) |
| `OWNER_REPORT_EMAIL` | Owner's email address where the summary is sent |
| `EMAIL_FROM` | Verified sender address in Resend or Brevo (e.g. `Mobile Touch <reports@yourdomain.com>`) |
| `APP_PUBLIC_URL` | Your public app URL (falls back to `RENDER_EXTERNAL_URL` if unset) |

> **Provider detection:** Keys starting with `xkeysib-` use Brevo automatically; otherwise Resend is used (override anytime with `EMAIL_PROVIDER=resend` or `EMAIL_PROVIDER=brevo`).

---

## 3. GitHub Actions Setup (08:00 IST Daily)

The workflow [.github/workflows/daily-summary.yml](file:///c:/AIProjects/Mobile%20Touch/Mobile%20Touch/.github/workflows/daily-summary.yml) runs at `30 2 * * *` UTC (**08:00 IST**). It first polls `/api/health` every 20 seconds for up to 3 minutes until the Render free-plan server wakes up, then calls `/api/reports/daily-summary` (retrying up to 3 times, 30 seconds apart).

1. Open your **private** GitHub repository → **Settings** → **Secrets and variables** → **Actions**.
2. Add two repository secrets:
   - **`APP_PUBLIC_URL`**: Your Render or custom domain URL (e.g. `https://mobile-touch.onrender.com`, no trailing slash)
   - **`CRON_SECRET`**: Exact same value as `CRON_SECRET` in Render
3. Test anytime from **Actions → Owner Daily Summary Email → Run workflow**.

---

## 4. Testing from Settings

1. Sign in as **Owner** and open **Settings**.
2. In the **Owner Daily Summary** section, click **Send test summary** to send a `[TEST]` email for yesterday's date immediately.
