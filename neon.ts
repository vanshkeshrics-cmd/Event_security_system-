import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // Declare your Neon services here
  auth: true,
  functions: {
    api: {
      name: "SPORTIKA API",
      source: "backend/src/index.js",
      env: {
        APP_ENV: "production",
        ALLOWED_ORIGINS: { value: process.env.ALLOWED_ORIGINS, required: true },
        INITIAL_ADMIN_EMAIL: { value: process.env.INITIAL_ADMIN_EMAIL, required: true },
        INITIAL_ADMIN_NAME: { value: process.env.INITIAL_ADMIN_NAME, required: false },
        QR_TOKEN_PEPPER: { value: process.env.QR_TOKEN_PEPPER, required: true },
        GOOGLE_OAUTH_CLIENT_ID: { value: process.env.GOOGLE_OAUTH_CLIENT_ID, required: true },
        GOOGLE_OAUTH_CLIENT_SECRET: { value: process.env.GOOGLE_OAUTH_CLIENT_SECRET, required: true },
        GOOGLE_OAUTH_REFRESH_TOKEN: { value: process.env.GOOGLE_OAUTH_REFRESH_TOKEN, required: true },
        GOOGLE_DRIVE_ROOT_FOLDER_ID: { value: process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID, required: true },
        GMAIL_APPS_SCRIPT_URL: { value: process.env.GMAIL_APPS_SCRIPT_URL, required: true },
        GMAIL_WEBHOOK_SECRET: { value: process.env.GMAIL_WEBHOOK_SECRET, required: true },
        MAX_DOCUMENT_SIZE_MB: "5",
        MAX_PLAYERS_PER_TEAM: "20",
        DEFAULT_EVENT_SESSION_ID: "MAIN",
      },
    },
  },
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
