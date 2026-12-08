# Peso Expense Tracker — Vercel website

A web app (also installable as a PWA) where users register, log in, and track
income & spending in Philippine pesos. Data saves per-user in the cloud
(Vercel Blob), so logging in on another device shows the same data.

Features:
- Register / Login with email + password (hashed with scrypt, sessions via
  signed HttpOnly cookie)
- Email verification code (6 digits, 10 minutes) on registration
- "Continue with Google" (Google OAuth)
- Income + expenses, categories (Food / Transport / Load / Bills / Shopping / Other),
  wallets (Cash / GCash / Bank) with live balances
- Monthly budgets per category, savings goals, daily summary + today / week / month totals
- PWA: manifest + service worker, "Add to Home Screen" prompt (optional, never forced),
  works in a normal browser tab without installing

## What is already set up

- Vercel Blob store **`peso-expense-tracker-data`** (id `store_rFn9MOjnvC5wnYNB`,
  public, region `sin1` / Singapore) — created in the Vercel team account.
  It still needs to be **connected to this project** (see "Still to do" below).
  The app uses it through the `@vercel/blob` SDK with OIDC auth, so **no static
  Blob token is needed** once the store is connected to the project.
  (An earlier private store `peso-expense-tracker` / `store_9RI1heZ4lQ1Ygv8k`
  was also created but is not used — the installed `@vercel/blob` v1 only
  supports public blobs, so user records are stored under unguessable SHA-256
  hash pathnames instead.)
- **Still to do (blocked):** the connected Vercel account cannot create new
  projects (403 on `POST /v11/projects`), so the `peso-expense-tracker`
  project itself does not exist yet and this app is not deployed. To finish:
  1. In the Vercel dashboard, create a project named `peso-expense-tracker`
     (or grant the connected account project-creation permission), then deploy
     this folder to it.
  2. In the dashboard, connect the `peso-expense-tracker-data` Blob store to
     that project (Storage → peso-expense-tracker-data → Connect Project), or
     create a new Blob store from the project with the project selected.
  3. Add the environment variables below, then redeploy.

## Environment variables (Vercel → Project → Settings → Environment Variables)

| Variable | Required? | What it does | Where to get it |
|---|---|---|---|
| `AUTH_SECRET` | Yes — set before real users sign up | Signs login session cookies. Any long random string (e.g. 64 hex chars). | Generate one: run `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` and paste the output. |
| `BLOB_READ_WRITE_TOKEN` | Only if OIDC does not work | Static token for the Blob store (fallback). | Vercel Dashboard → Storage → peso-expense-tracker → `.env.local` tab → copy `BLOB_READ_WRITE_TOKEN`. Normally NOT needed — the store just needs to be connected to this project. |
| `GOOGLE_CLIENT_ID` | For Google login | Google OAuth client ID | Google Cloud Console (https://console.cloud.google.com/) → create a project → APIs & Services → Credentials → Create Credentials → OAuth client ID → Web application. Authorized redirect URI: `https://<your-site-domain>/api/auth/google/callback` (use the real Vercel URL, e.g. `https://peso-expense-tracker.vercel.app/api/auth/google/callback`). |
| `GOOGLE_CLIENT_SECRET` | For Google login | Google OAuth client secret | Same screen as the Client ID — copy the secret. |
| `RESEND_API_KEY` | For real verification emails | Sends the 6-digit code by email (Resend free tier: 100 emails/day). | https://resend.com → Sign up → API Keys → Create API Key → paste as `RESEND_API_KEY`. |
| `EMAIL_FROM` | Optional | The "from" address for verification emails. Default: `Peso Expense Tracker <onboarding@resend.dev>`. | After verifying your own domain in Resend, set e.g. `Peso Expense Tracker <hello@yourdomain.com>`. Without a verified domain, keep the default. |

**If a variable is missing, the app says so honestly instead of faking it:**
- No `RESEND_API_KEY` → the verification code is shown on screen (labelled "dev mode") so registration still works for testing.
- No Google credentials → the "Continue with Google" button shows "(not set up yet)" and explains what is missing.
- No `AUTH_SECRET` → sessions use a dev fallback and the dashboard shows a setup warning. Set a real one before real users sign up (changing it later logs everyone out once).
- Blob store not connected → registration / login show "Cloud storage is not connected yet".

## Deploy

This project is deployed to Vercel as project `peso-expense-tracker`
(framework: vite, build `npm run build`, install `npm install`,
output `dist`, node 22.x). After adding/changing env vars, redeploy
(Vercel → Deployments → ⋯ → Redeploy) — env vars only take effect on a new deployment.

## Local dev

```bash
npm install
npm run dev
```

API routes (`/api/*`) only run on Vercel, not in `vite dev` — use a Vercel
preview/production deployment to test login and cloud save end to end.
