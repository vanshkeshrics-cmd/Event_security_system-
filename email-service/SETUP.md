# SPORTIKA — Gmail Apps Script Setup & Migration Guide

## First-Time Setup (Temporary Gmail)
1. Sign in to the Gmail account you want to send notifications from.
2. Open [script.google.com](https://script.google.com) → **New Project**.
3. Paste the contents of [`Code.gs`](./Code.gs) into the editor.
4. Go to **Project Settings → Script Properties** and add:
   - Key: `WEBHOOK_SECRET`
   - Value: a long random secret (copy the exact same value into `GMAIL_WEBHOOK_SECRET` in `.env`).
5. Click **Deploy → New Deployment → Web App**:
   - Execute as: **Me**
   - Who has access: **Anyone** *(protected by `WEBHOOK_SECRET` check inside `doPost`)*
6. Copy the generated Web App URL into `GMAIL_APPS_SCRIPT_URL` in `.env`.

## Switching to the Official Event Gmail Later
Because Gmail addresses cannot be renamed, switching is simply:
1. Repeat steps 1–6 inside the official event Gmail account.
2. Replace `GMAIL_APPS_SCRIPT_URL` and `GMAIL_WEBHOOK_SECRET` in your backend environment variables.
3. No backend or frontend code changes are needed.

## Quota Reminder
- Free `@gmail.com`: **100 email recipients / 24 hours**.
- Google Workspace account: **1,500 recipients / 24 hours**.
