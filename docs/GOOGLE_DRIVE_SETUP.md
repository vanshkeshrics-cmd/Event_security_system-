# Google Drive Setup (Option A: OAuth 2.0 Refresh Token)

> **Critical:** Do **NOT** use a Google Cloud Service Account with a personal `@gmail.com` account. Service accounts have **0 bytes** of Drive storage quota and fail with `storageQuotaExceeded`.

## 1. Create the Private Root Folder in Drive
1. Sign in to your Gmail account (temporary dev Gmail for now).
2. Create a folder named `SPORTIKA_DOCUMENTS` in **My Drive**.
3. Leave sharing as **Restricted** (never "Anyone with the link").
4. Copy its folder ID from the URL (`https://drive.google.com/drive/folders/<FOLDER_ID>`) into `GOOGLE_DRIVE_ROOT_FOLDER_ID` in `.env`.

## 2. Create an OAuth 2.0 Client (Google Cloud Console)
1. Go to Google Cloud Console → Create a project (e.g. `SPORTIKA-Dev`).
2. Enable **Google Drive API**.
3. Configure **OAuth consent screen**:
   - User Type: **External**
   - Add your Gmail account as a Test User while testing.
   - **Important before launch:** Publish the app to **In Production** — apps left in *Testing* mode automatically expire OAuth refresh tokens every **7 days**.
4. Add only this narrow scope:
   - `https://www.googleapis.com/auth/drive.file` *(backend can only access files/folders it created itself).*
5. Create **Credentials → OAuth client ID → Web application**.
6. Save `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` into `.env` (never commit!).

## 3. Generate the Refresh Token
1. Use Google OAuth 2.0 Playground (with your own Client ID/Secret selected in its gear settings) or a small one-time local script to authorize `https://www.googleapis.com/auth/drive.file` as the owning Gmail account.
2. Exchange the authorization code for tokens and copy the `refresh_token` into `GOOGLE_OAUTH_REFRESH_TOKEN` in `.env`.

## 4. Target Folder Hierarchy Created Automatically by Backend
```text
SPORTIKA_DOCUMENTS/
├── TEAM_001/
│   ├── PLAYER_001/
│   │   ├── NOC.pdf
│   │   └── STUDENT_ID.pdf
│   └── PLAYER_002/
│       ├── NOC.pdf
│       └── STUDENT_ID.jpg
└── TEAM_002/
    └── ...
```

## 5. Switching from Temporary Gmail to Official Event Gmail Later
1. Use **only dummy PDFs/images** during development on the temporary Gmail.
2. On the official event Gmail: create a fresh private `SPORTIKA_DOCUMENTS` folder.
3. Authorize a new OAuth 2.0 refresh token for the official Gmail.
4. Update `GOOGLE_OAUTH_REFRESH_TOKEN` and `GOOGLE_DRIVE_ROOT_FOLDER_ID` in your backend environment variables (and `GMAIL_APPS_SCRIPT_URL` / `GMAIL_WEBHOOK_SECRET` for email).
