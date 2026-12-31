# SPORTIKA — Database Design

Migration source of truth: [`backend/migrations/001_initial_schema.sql`](../backend/migrations/001_initial_schema.sql)

## Core Tables

| Table | Purpose | Key Constraints |
|---|---|---|
| `profiles` | App user profile & RBAC role (`ADMIN`, `TEAM_LEADER`, `VERIFICATION_LEAD`) | Linked by UUID to Neon Auth user; unique lowercase email |
| `games` | Sports/events managed by Admin | Unique `game_name`, `is_active` flag |
| `teams` | College team registration | Unique `team_code` (`TEAM_001`...), unique `drive_folder_id`, controlled `team_status` |
| `players` | Players belonging to a team | Unique `(team_id, player_code)`, unique `drive_folder_id` |
| `documents` | Metadata & verification state for each player's `NOC` / `STUDENT_ID` | Unique `(player_id, document_type)`, unique `drive_file_id`, strict MIME & size checks |
| `team_assignments` | Assigns a team to a Verification Lead | Partial unique index: max 1 active lead assignment per team |
| `qr_tokens` | SHA-256 + pepper hash of constant opaque QR token | Unique `token_hash`; partial unique index: max 1 active (unrevoked) QR per team |
| `attendance` | Event-day `PRESENT` / `ABSENT` records | Unique `(player_id, event_session_id)` prevents duplicates |
| `activity_logs` | Non-sensitive audit trail | Stores action, actor, target ID, safe metadata JSON (no secrets/docs/tokens) |

## Database-Level Completion Rule

`is_team_verification_complete(p_team_id UUID)` returns `TRUE` **only when**:
1. The team has at least 1 registered player.
2. Every player has exactly 1 `NOC` row and 1 `STUDENT_ID` row in `documents`.
3. Every one of those documents has `verification_status = 'VERIFIED'`.

## Why Store Both Human Codes & Drive IDs?
- `team_code` (`TEAM_001`) and `player_code` (`PLAYER_001`) give clean, readable Google Drive folder names.
- `drive_folder_id` and `drive_file_id` are what the backend actually uses for API calls, because Google Drive allows duplicate folder names.
