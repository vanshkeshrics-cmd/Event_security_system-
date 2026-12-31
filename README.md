# SPORTIKA

Web-based sports event registration, document verification, and QR-based attendance management system.

- **Expected users:** ~300–500
- **Initial budget:** ₹0 (free-tier services)
- **Status:** Project skeleton & architecture initialized (Stage 1 pending Neon/Google setup)

## Finalized Architecture

| Layer | Technology | Location |
|---|---|---|
| Frontend | HTML5, CSS3, Vanilla JavaScript | `frontend/` (deployed to **Cloudflare Pages**) |
| Backend API | Plain JavaScript (ES Modules) | `backend/` (deployed to **Neon Functions**) |
| Database | Neon PostgreSQL | `backend/migrations/` |
| Authentication | Neon Auth (managed Better Auth) | Backend-verified sessions |
| Private Document Storage | Google Drive API (**OAuth 2.0 Refresh Token**, `drive.file` scope) | `SPORTIKA_DOCUMENTS/TEAM_XXX/PLAYER_XXX/` |
| Automated Emails | Google Apps Script + Gmail | `email-service/` |
| QR Attendance | Constant opaque token generated after full verification | Stored hashed in `qr_tokens` |

## Key Rules

1. **Both `NOC` and `STUDENT_ID`** must be `VERIFIED` for every registered player before a team can be marked `COMPLETED`.
2. **QR code generation & Gmail notification** happen only after full verification completes. The QR token stays constant (no auto-expiry), with an Admin-only revoke/reissue capability.
3. **Never expose Google Drive URLs or secrets to the frontend.** All document uploads, views, and deletions go through the authenticated backend API.
4. **Never use real student documents during development.** Use dummy PDFs/images only until authentication, RBAC, and private Drive access are fully tested.

## Folder Overview

- `frontend/` — Public pages & 3 role portals (`admin/`, `team-leader/`, `verification-lead/`)
- `backend/` — Serverless JavaScript API, middleware, validators, DB migrations, and tests
- `email-service/` — Google Apps Script (`Code.gs`) for automated Gmail notifications
- `docs/` — Decisions, database design, API design, Google Drive setup, and test plan

## Documentation

- [docs/APP_DECISIONS.md](docs/APP_DECISIONS.md)
- [docs/DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md)
- [docs/API_DESIGN.md](docs/API_DESIGN.md)
- [docs/GOOGLE_DRIVE_SETUP.md](docs/GOOGLE_DRIVE_SETUP.md)
- [docs/TEST_PLAN.md](docs/TEST_PLAN.md)
- [email-service/SETUP.md](email-service/SETUP.md)
