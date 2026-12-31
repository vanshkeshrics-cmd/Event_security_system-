// Public frontend configuration ONLY.
// NEVER put database passwords, OAuth secrets, Drive IDs, or webhook secrets here.

export const CONFIG = Object.freeze({
  API_BASE_URL: 'http://localhost:8787',
  MAX_DOCUMENT_SIZE_MB: 5,
  ALLOWED_EXTENSIONS: ['.pdf', '.jpg', '.jpeg', '.png'],
});
