# SPORTIKA — Application Decisions

Track locked-in architectural and policy decisions here before coding each stage.

## Locked Decisions

| Area | Decision |
|---|---|
| Backend language | Plain JavaScript (`.js`, ES Modules) |
| Frontend hosting | Cloudflare Pages (`frontend/` only — never deploy repo root) |
| Database & Auth | Neon PostgreSQL + Neon Auth (managed Better Auth) |
| File storage | Google Drive API (**Option A: OAuth 2.0 Refresh Token**, narrow `drive.file` scope) |
| Drive hierarchy | `SPORTIKA_DOCUMENTS / TEAM_XXX / PLAYER_XXX / NOC.<ext> & STUDENT_ID.<ext>` |
| Drive access | Private only — backend streams files after RBAC check; never public links |
| Completion rule | Every player must have **both** `NOC` and `STUDENT_ID` with status `VERIFIED` |
| QR generation | Generated **after** full team verification completes |
| QR expiry | Constant (no automatic expiry); Admin retains `revoked_at` emergency override |
| Automated email | Sent automatically via Google Apps Script + Gmail once team verification completes |
| Attendance location | Inside Verification Lead portal (`frontend/verification-lead/attendance.html`) |
| Temp email migration | All owner credentials, Drive root ID, Apps Script URL, and initial Admin email live in `.env` |

## Pending Parameters (Confirm Before Building Stage 6–9 Forms)

| Parameter | Temporary Placeholder | Notes |
|---|---|---|
| Max players per team | `20` | Set in `MAX_PLAYERS_PER_TEAM` |
| Max file size per document | `5 MB` | Set in `MAX_DOCUMENT_SIZE_MB` |
| Allowed file formats | `PDF`, `JPG`, `PNG` | Validated by extension, MIME, size & magic bytes |
| Team name | Optional | `college_name` is required |
| Required player details | `player_name` | Extra fields stored in `players.extra_details` JSONB |
| Event sessions | Single (`MAIN`) | Schema supports multiple via `event_session_id` |
| Attendance editing after save | To decide | Recommend Admin-only override with audit log |
| Document retention / deletion | To decide | Delete real student docs after event window closes |
| Deployment domain | `*.pages.dev` initially | Custom domain optional |
