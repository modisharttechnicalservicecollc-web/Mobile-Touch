# Deploying Mobile Touch on Render (Free Plan, Single Web Service)

This guide deploys Mobile Touch as **one Node.js web service** on Render:
- The Express API serves the built React web app (`SERVE_WEB=true`).
- Your database and authentication stay on **Supabase**.

---

## Step 1: Create a PRIVATE GitHub Repository and Push Safely

1. Sign in to GitHub and click **New repository**.
2. Name it (for example `mobile-touch`), select **Private** (very important), and click **Create repository**.
3. Open PowerShell in the project root (`c:\AIProjects\Mobile Touch\Mobile Touch`) and initialize/check git:

   ```powershell
   git status
   ```

4. **Confirm no `.env` files will be pushed** (only `.env.example` should appear, never `.env`):

   ```powershell
   git add -A
   git status
   git diff --cached --name-only | findstr /i ".env"
   ```

   - Expected output: only `.env.example` files (or nothing if unchanged).
   - If you ever see `apps/api/.env` or `apps/web/.env`, **STOP** and run `git reset HEAD apps/api/.env apps/web/.env` before committing.

5. Commit and push to your private GitHub repository:

   ```powershell
   git commit -m "Prepare Mobile Touch for Render deployment"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```

---

## Step 2: Create the Web Service on Render from `render.yaml`

1. Sign in to [Render](https://render.com) (you can sign in with GitHub).
2. Click **New +** → **Blueprint**.
3. Connect your GitHub account if asked, and select your **private** `mobile-touch` repository.
4. Render reads `render.yaml` automatically and sets:
   - **Plan:** Free
   - **Build Command:** `npm ci --include=dev && npm run build`
   - **Start Command:** `node apps/api/index.js`
   - **Health Check Path:** `/api/health`

---

## Step 3: Enter Environment Variables in the Render Dashboard

Render will prompt you for the secret/dashboard variables listed in `render.yaml` (`sync: false`). Enter each value in the Render UI (never commit them to git):

| Variable | Where to get it |
|---|---|
| `SUPABASE_URL` | Supabase Dashboard → **Project Settings** → **API** → Project URL |
| `SUPABASE_SECRET_KEY` | Supabase Dashboard → **Project Settings** → **API** → Secret key (`service_role` / secret key) |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase Dashboard → **Project Settings** → **API** → Publishable / `anon` key |
| `VITE_SUPABASE_URL` | Same value as `SUPABASE_URL` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Same value as `SUPABASE_PUBLISHABLE_KEY` |
| `CORS_ORIGINS` | Your Render URL once created, e.g. `https://mobile-touch.onrender.com` (no trailing slash) |
| `APP_PUBLIC_URL` | Public app URL for WhatsApp links & emails (e.g. `https://app.yourdomain.com`, or leave blank to use `RENDER_EXTERNAL_URL`) |
| `CRON_SECRET` | Random secret string protecting the daily summary email endpoint (see `docs/DAILY_SUMMARY.md`) |
| `EMAIL_API_KEY` | Resend or Brevo API key for owner daily summary emails |
| `OWNER_REPORT_EMAIL` | Owner email address to receive the daily summary |
| `EMAIL_FROM` | Verified sender email address (e.g. `Mobile Touch <reports@yourdomain.com>`) |

These values are already pre-filled in `render.yaml`:
- `SERVE_WEB=true`
- `NODE_ENV=production`
- `BUSINESS_TIMEZONE=Asia/Kolkata`

> **Tip:** After the first deploy finishes and you see your exact `https://<service>.onrender.com` URL, double-check that `CORS_ORIGINS` matches it (with `https://` and no trailing `/`). Also add `https://<service>.onrender.com` to **Supabase Dashboard → Authentication → URL Configuration → Site URL / Redirect URLs**.

---

## Step 4: Deploy and Test `/api/health`

1. Click **Apply** / **Deploy** in Render and wait for the build (`npm ci --include=dev && npm run build`) and server startup to finish.
2. Open your browser and visit:
   `https://<your-service>.onrender.com/api/health`
3. You should see JSON similar to:

   ```json
   {
     "success": true,
     "application": "Mobile Touch",
     "server": "Online",
     "database": "Connected"
   }
   ```

4. Then visit `https://<your-service>.onrender.com/` and sign in to confirm the web app loads and connects to the API on the same origin.

---

## Step 5: Keep the Free Service Awake (Uptime Monitor)

Render's free plan sleeps after 15 minutes of inactivity, which makes the first request take ~30–60 seconds. To prevent staff from waiting during shop hours:

1. Create a free account on [UptimeRobot](https://uptimerobot.com) (or any similar free uptime monitor).
2. Click **Add New Monitor**:
   - **Monitor Type:** `HTTP(s)`
   - **Friendly Name:** `Mobile Touch Health`
   - **URL (or IP):** `https://<your-service>.onrender.com/api/health`
   - **Monitoring Interval:** `10 minutes` (or `5 minutes`)
3. Save the monitor. It will ping `/api/health` automatically so the service stays awake.

---

## Step 6: Adding a Custom Domain Later (e.g. `app.yourdomain.com`)

1. In Render, open your `mobile-touch` service → **Settings** → **Custom Domains** → **Add Custom Domain**.
2. Enter your domain (for example `app.yourdomain.com`). Render will show a **CNAME** (or **A** record for apex domains) to add at your domain registrar/DNS provider (such as Cloudflare, Namecheap, or GoDaddy).
3. Add the DNS record at your registrar, then return to Render and click **Verify**. Render issues a free SSL certificate automatically once DNS propagates.
4. Update these environment variables in Render:
   - `APP_PUBLIC_URL=https://app.yourdomain.com` (no trailing slash)
   - `CORS_ORIGINS=https://app.yourdomain.com,https://<your-service>.onrender.com`
5. In **Supabase Dashboard → Authentication → URL Configuration**, add `https://app.yourdomain.com` to **Site URL** and **Redirect URLs**.
6. Trigger a manual deploy (or save env vars in Render) so the new `APP_PUBLIC_URL` and `CORS_ORIGINS` take effect for CORS, WhatsApp bill links, and daily summary emails.
