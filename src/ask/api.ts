import type { SupabaseClient } from "@supabase/supabase-js";
import type { AskState, RunRecord, Artifact } from "../../ask/contracts";
export const askEnabled = import.meta.env.VITE_ASK_ENABLED === "true";
// Workspace access and paid generation are enabled separately after review.
// Browser fixtures use these same flags, never a production test bypass.
export const generationEnabled =
  askEnabled && import.meta.env.VITE_ASK_GENERATION_ENABLED === "true";
export type Intent = {
  id: string;
  operation: "create" | "update" | "delete";
  day: string;
  mood: "green" | "amber" | "red" | null;
  note: string | null;
  previous: { mood: "green" | "amber" | "red"; note: string } | null;
};
export type BatchIntent = { id: string; changes: Omit<Intent, "id">[] };
export interface AskApi {
  call<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T>;
}
export function askApi(client: SupabaseClient): AskApi {
  return {
    async call<T>(body: Record<string, unknown>, signal?: AbortSignal) {
      signal?.throwIfAborted();
      const { data, error } = await client.functions.invoke("ask-jus", {
        body,
        signal,
      });
      signal?.throwIfAborted();
      if (error) {
        let message =
          "Ask jus. is unavailable. Check your connection and try again.";
        try {
          const result = await error.context?.json();
          if (typeof result?.message === "string") message = result.message;
        } catch {
          /* Never expose SDK/provider errors or request bodies. */
        }
        throw new Error(message);
      }
      return data as T;
    },
  };
}
export type { AskState, RunRecord, Artifact };
