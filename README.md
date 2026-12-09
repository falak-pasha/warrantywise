# WarrantyWise – Purchase Receipt and Warranty Expiry Assistant

WarrantyWise is a web app where you store your purchases (product, shop, price,
receipt) and their warranty period. It shows which warranties are **active**,
**expiring soon** or **expired**, keeps a history of repairs, and **emails you
30, 7 and 1 day before a warranty ends** so you never miss a free repair.

## Screenshots

| Dashboard | Details panel | Mobile |
|-----------|---------------|--------|
| _add screenshot_ | _add screenshot_ | _add screenshot_ |

<!-- Put images in a /screenshots folder and use: ![Dashboard](screenshots/dashboard.png) -->

## Features

- **Accounts**: sign up, log in, log out (Supabase Auth). Each user sees only their own data.
- **Dashboard**: progress ring (% under warranty), "Pay attention" card (2 products expiring soonest), and Active / Expiring soon / Expired counts.
- **Products**: add, edit and delete them. The expiry date is calculated automatically (purchase date + warranty months).
- **Receipts**: upload an image or PDF (max 5 MB) to a private Storage bucket. It is viewed through a temporary signed link.
- **Search and filters**: search by name or brand, filter by category (sidebar) and status.
- **Service records**: add, list and delete repairs, with the total service cost.
- **Alerts**: a bell with a count and a warning banner inside the app, plus daily email reminders (30 / 7 / 1 days) through a Supabase Edge Function and Resend. These can be turned on or off per product.
- **Responsive**: on mobile the sidebar becomes a hamburger menu.

## Tech stack

| Part | Technology |
|------|------------|
| Front end | HTML, CSS, vanilla JavaScript (no frameworks) |
| Login | Supabase Auth |
| Database | Supabase PostgreSQL with Row Level Security |
| Files | Supabase Storage (private bucket `receipts`) |
| Email | Supabase Edge Function (Deno/TypeScript) + Resend + pg_cron |
| Hosting | Netlify |

## Folder structure

```
index.html            Login page
signup.html           Sign-up page
dashboard.html        Main app (only for logged-in users)
css/style.css         All styling
js/config.js          Supabase URL + publishable key (safe to share)
js/auth.js            Sign up, log in, log out, page protection
js/utils.js           Helpers: dates, status, categories, safe text, toast
js/api.js             Every Supabase call (products, receipts, services)
js/dashboard.js       Draws the dashboard and handles clicks
sql/schema.sql        Tables, Row Level Security, Storage bucket (run once)
sql/schedule_alerts.sql  Daily schedule for the email function + test
supabase/functions/send-expiry-alerts/index.ts   Email reminder function
netlify.toml          Netlify settings
```

## Setup

### 1. Database
Supabase → **SQL Editor** → New query → paste all of `sql/schema.sql` → **Run**.
This creates the tables, the security rules and the private `receipts` bucket.

### 2. Connect the website
Put your Project URL and publishable (anon) key in `js/config.js`
(Supabase → Project Settings → API Keys).

### 3. Run locally
In VS Code, right-click `index.html` → **Open with Live Server**. You can also run
`python3 -m http.server 8000` in this folder and open http://localhost:8000.

### 4. Email reminders
1. **Resend**: create an account at resend.com → **API Keys** → *Create API key* → copy it (it starts with `re_`).
   - Without your own domain, Resend can only send **to the email address you signed up to Resend with**, from `onboarding@resend.dev`. That is fine for a demo. To email anyone, verify a domain in Resend → Domains and set `FROM_EMAIL`.
2. **Invent a CRON_SECRET**: any long random text. Example: run `openssl rand -hex 24` in Terminal.
3. **Deploy the function** (Supabase dashboard, no installs):
   Edge Functions → **Deploy a new function** → **Via Editor** → name it exactly `send-expiry-alerts` → paste `supabase/functions/send-expiry-alerts/index.ts` → **Deploy**.
   Then open the function → **Details** → turn **OFF "Verify JWT"** (also called *Enforce JWT verification*) → Save.
   The function checks its own `CRON_SECRET` instead.
4. **Set secrets**: Edge Functions → **Secrets** → add:
   - `RESEND_API_KEY` = your `re_...` key
   - `CRON_SECRET` = the text from step 2
   - `APP_URL` = your Netlify link (optional)
   - `FROM_EMAIL` = e.g. `WarrantyWise <alerts@yourdomain.com>` (optional, only with a verified domain)
5. **Schedule it**: open `sql/schedule_alerts.sql`, copy it into the SQL Editor, replace
   `PASTE-YOUR-CRON-SECRET-HERE` with your CRON_SECRET **in the editor only**, and Run.
   Don't save the real secret in the file.
6. **Test**:
   - In the app, add a product whose expiry is exactly 7 days from today. For example, warranty = 12 months and purchase date = (today + 7 days) minus 1 year.
   - In the SQL Editor, run the "ONE-CLICK MANUAL TEST" lines at the bottom of `schedule_alerts.sql`.
   - Or use Terminal:
     ```bash
     curl -X POST "https://utqavhfccibocmibbtnq.supabase.co/functions/v1/send-expiry-alerts" \
       -H "x-cron-secret: YOUR_CRON_SECRET" -H "Content-Type: application/json" -d '{}'
     ```
     Send `-d '{"dryRun": true}'` to see what *would* be sent without emailing.
   - The answer lists `sent`, `skipped` (already sent) and `errors`. Run it a second time: the email now appears under `skipped`, which proves no email is sent twice.

**CLI alternative** for step 3: `brew install supabase/tap/supabase`, then `supabase login`,
then `supabase link --project-ref utqavhfccibocmibbtnq`, then
`supabase secrets set RESEND_API_KEY=re_xxx CRON_SECRET=xxx`, then
`supabase functions deploy send-expiry-alerts --no-verify-jwt`.

### 5. Deploy to Netlify
- **Drag and drop**: app.netlify.com → *Add new site* → *Deploy manually* → drag this whole folder in.
- **Or GitHub**: push this folder to GitHub → Netlify → *Import from Git* → choose the repo. Leave the build command empty. The publish directory is `.` (already set in `netlify.toml`).
- Then in Supabase → **Authentication → URL Configuration**, set **Site URL** to your Netlify link
  and add it to **Redirect URLs**. That makes the email confirmation links open your live site.

## Where the keys live (security)

| Key | Safe in code / GitHub? | Where it goes |
|-----|-----------------|---------------|
| Supabase Project URL | Yes | `js/config.js` |
| Supabase publishable / anon key | Yes (Row Level Security protects the data) | `js/config.js` |
| Supabase secret / service_role key | **No** | Never typed anywhere. Supabase gives it to the Edge Function automatically |
| Resend API key | **No** | Supabase → Edge Functions → Secrets |
| CRON_SECRET | **No** | Edge Function Secrets + Supabase Vault (via `schedule_alerts.sql`) |

`.gitignore` blocks `.env` files from being uploaded to GitHub.
