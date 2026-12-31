# SPORTIKA — API Design (Planned Endpoints)

All protected routes require a valid Neon Auth session. Every route checks role-based access control (RBAC) server-side before touching PostgreSQL or Google Drive.

## Auth
- `GET /api/auth/me` — Return current user profile & role (never expose secrets).
- `POST /api/auth/logout` — End current session.

## Admin (`ADMIN` only)
- `GET /api/admin/dashboard` — Counts for teams, verification progress, attendance summary.
- `GET /api/admin/users` — List users.
- `POST /api/admin/users` — Create/invite user with role.
- `PATCH /api/admin/users/:id` — Activate/deactivate user or change role.
- `POST /api/admin/games` / `PATCH /api/admin/games/:id` — Manage games.
- `GET /api/admin/teams` — List all teams & players.
- `POST /api/admin/assignments` — Assign a team to a Verification Lead.
- `GET /api/admin/attendance` — Attendance summaries across teams.
- `GET /api/admin/logs` — Paginated non-sensitive activity logs.
- `POST /api/admin/teams/:id/revoke-qr` — Emergency revoke & reissue constant QR token.

## Games (authenticated)
- `GET /api/games` — Active games list for registration dropdown.

## Team Leader (`TEAM_LEADER` — own team only)
- `GET /api/teams/mine` — Own registered team(s), player statuses, and QR availability.
- `POST /api/teams` — Create team & players (`TEAM_XXX` / `PLAYER_XXX` codes + private Drive folders).
- `GET /api/teams/:id` — Team details (Admin, assigned Lead, or owning Team Leader only).
- `POST /api/teams/:id/submit` — Submit team for verification (requires all docs uploaded).
- `GET /api/teams/:id/qr` — Retrieve constant QR payload once `team_status = 'COMPLETED'`.

## Documents (strict RBAC + private Google Drive streaming)
- `POST /api/players/:playerId/documents/:type` — Upload `NOC` or `STUDENT_ID` (`TEAM_LEADER` owner only; validates extension, MIME, size & magic bytes).
- `GET /api/documents/:id/view` — Stream file bytes securely from Google Drive (`ADMIN`, assigned `VERIFICATION_LEAD`, or owning `TEAM_LEADER`). Never returns raw Drive URL.
- `DELETE /api/documents/:id` — Delete/replace before verification completes (`TEAM_LEADER` owner or `ADMIN`).

## Verification Lead (`VERIFICATION_LEAD` — assigned teams only)
- `GET /api/verification/teams` — List only assigned teams.
- `GET /api/verification/teams/:id` — Full player & document verification view.
- `PATCH /api/verification/documents/:id` — Mark `VERIFIED` or `REJECTED` (reason required for `REJECTED`).
- `POST /api/verification/teams/:id/complete` — Checks DB function `is_team_verification_complete()`. If true: sets `COMPLETED`, generates constant QR token (stores hash only), and sends automated Gmail via Apps Script.

## Attendance (`VERIFICATION_LEAD` for assigned teams; `ADMIN` oversight)
- `POST /api/attendance/scan` — Validate opaque QR token hash & lead assignment; returns team + player roster.
- `POST /api/attendance/teams/:id` — Save `PRESENT` / `ABSENT` statuses; prevents duplicate rows per `(player_id, event_session_id)`; returns final present headcount.
