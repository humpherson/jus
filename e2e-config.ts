// Synthetic public client configuration for browser tests. No real accounts or
// production API requests belong in the ordinary CI browser suite.
export const e2eEnvironment = {
  VITE_SUPABASE_URL: "https://security-test.supabase.co",
  VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_browser_test_only",
  VITE_ACCOUNT_DELETION_ENABLED: "true",
  VITE_ASK_ENABLED: "true",
  VITE_ASK_GENERATION_ENABLED: "true",
};
