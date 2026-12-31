# SPORTIKA — Security & Functional Test Plan

- [ ] Unauthenticated requests to every private API route return `401`.
- [ ] `TEAM_LEADER` cannot call `ADMIN` or `VERIFICATION_LEAD` endpoints (`403`).
- [ ] `VERIFICATION_LEAD` can view/verify/mark attendance **only** for assigned teams (`403` for others).
- [ ] Users cannot modify their own `role` via request payload tampering.
- [ ] Invalid file extensions, spoofed MIME types (failed magic-byte check), and oversized files are rejected server-side.
- [ ] Documents are created privately in `SPORTIKA_DOCUMENTS/TEAM_XXX/PLAYER_XXX/` and never shared publicly.
- [ ] `GET /api/documents/:id/view` blocks cross-team access attempts by changing document IDs.
- [ ] `POST /api/verification/teams/:id/complete` fails if **any** player is missing an `NOC` or `STUDENT_ID`, or if even **one** document is `PENDING` or `REJECTED`.
- [ ] Completing a team generates exactly one active constant QR token (hashed in `qr_tokens`) and sends one automated Gmail.
- [ ] Invalid or revoked QR tokens are rejected on `/api/attendance/scan`.
- [ ] Attendance cannot be duplicated for the same `(player_id, event_session_id)`.
- [ ] Final present headcount matches saved `PRESENT` rows.
- [ ] Password reset responses do not reveal whether an email exists.
- [ ] Activity logs capture key actions without secrets, passwords, QR plaintext tokens, or file contents.
- [ ] Rate limits trigger appropriately on login, reset, upload, and QR scan endpoints.
