-- ============================================================================
-- SPORTIKA — Migration 002: Encrypted constant QR token storage
-- Allows Team Leaders to re-download their constant QR code from the portal
-- without ever storing plaintext QR tokens in PostgreSQL.
-- Token is encrypted with AES-256-GCM using a key derived from QR_TOKEN_PEPPER.
-- ============================================================================

ALTER TABLE qr_tokens
  ADD COLUMN IF NOT EXISTS token_encrypted TEXT;
