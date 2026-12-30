import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { publicConfig } from "./config";
export type AccountCompletion = "password-changed" | "account-deleted";

export function reauthenticationClient() {
  const config = publicConfig(
    import.meta.env.VITE_SUPABASE_URL,
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  );
  if (!config) throw new Error("Account access is unavailable.");
  return createClient(config.url, config.key, {
    auth: {
      // A non-persistent client still uses BroadcastChannel. Give password
      // verification its own channel so its sign-out cannot clear the app
      // session before the trusted completion handler shows the result.
      storageKey: "jus-password-verification",
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export async function changePassword(
  account: { id: string; email: string },
  currentPassword: string,
  newPassword: string,
  isolated: SupabaseClient = reauthenticationClient(),
) {
  try {
    const result = await isolated.auth.signInWithPassword({
      email: account.email,
      password: currentPassword,
    });
    if (result.error || result.data.user?.id !== account.id)
      throw new Error("verification");
    const updated = await isolated.auth.updateUser({ password: newPassword });
    if (updated.error) throw new Error("update");
    const revoked = await isolated.auth.signOut({ scope: "global" });
    return { sessionsRevoked: !revoked.error };
  } finally {
    // This client never persists or replaces the application's session.
    await isolated.auth.signOut({ scope: "local" }).catch(() => {});
  }
}

export async function deleteAccount(
  client: SupabaseClient,
  password: string,
  confirmation: string,
) {
  const { error } = await client.functions.invoke("delete-account", {
    body: { password, confirmation },
  });
  if (error)
    throw new Error(
      "Deletion could not be confirmed. Your session may have expired. Check your account before retrying or contact support.",
    );
}
