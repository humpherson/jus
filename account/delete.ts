import type { SupabaseClient } from "@supabase/supabase-js";

type Dependencies = {
  siteUrl: string;
  caller: () => SupabaseClient;
  reauthenticate: () => SupabaseClient;
  admin: () => SupabaseClient;
};

// A separate browser-only endpoint. No account-management tool is exposed by MCP.
export function createDeleteAccountHandler(deps: Dependencies) {
  const origin = new URL(deps.siteUrl).origin;
  return async (request: Request): Promise<Response> => {
    const headers: Record<string, string> = {
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
      Vary: "Origin",
    };
    const reply = (status: number, message: string) =>
      new Response(JSON.stringify({ message }), { status, headers });
    if (request.headers.get("origin") !== origin)
      return reply(403, "Origin not allowed.");
    headers["Access-Control-Allow-Origin"] = origin;
    if (request.method === "OPTIONS")
      return new Response(null, {
        status: 204,
        headers: {
          ...headers,
          "Access-Control-Allow-Headers":
            "authorization, apikey, content-type, x-client-info",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
        },
      });
    if (request.method !== "POST") return reply(405, "Method not allowed.");
    const token = request.headers
      .get("authorization")
      ?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token) return reply(401, "Sign in again.");
    if (
      !request.headers
        .get("content-type")
        ?.toLowerCase()
        .startsWith("application/json")
    )
      return reply(415, "JSON required.");
    let password: string;
    try {
      if (Number(request.headers.get("content-length")) > 8192)
        return reply(413, "Request too large.");
      const reader = request.body?.getReader();
      if (!reader) return reply(400, "Confirmation required.");
      let size = 0;
      const chunks: Uint8Array[] = [];
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 8192) {
          await reader.cancel();
          return reply(413, "Request too large.");
        }
        chunks.push(value);
      }
      const buffer = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        buffer.set(chunk, offset);
        offset += chunk.length;
      }
      const body = JSON.parse(new TextDecoder().decode(buffer));
      if (
        !body ||
        Array.isArray(body) ||
        Object.keys(body).some(
          (k) => !["password", "confirmation"].includes(k),
        ) ||
        typeof body.password !== "string" ||
        !body.password ||
        body.password.length > 4096 ||
        body.confirmation !== "DELETE"
      )
        return reply(400, "Confirmation required.");
      password = body.password;
    } catch {
      return reply(400, "Invalid request.");
    }
    let reauth: SupabaseClient | undefined;
    try {
      const caller = deps.caller();
      const claimsResult = await caller.auth.getClaims(token);
      const claims = claimsResult.data?.claims;
      if (
        claimsResult.error ||
        !claims ||
        claims.client_id != null ||
        claims.role !== "authenticated" ||
        !(
          claims.aud === "authenticated" ||
          (Array.isArray(claims.aud) && claims.aud.includes("authenticated"))
        )
      )
        return reply(401, "A website sign-in is required.");
      const { data, error } = await caller.auth.getUser(token);
      const user = data.user;
      if (error || !user?.email || user.id !== claims.sub)
        return reply(401, "Sign in again.");
      reauth = deps.reauthenticate();
      const verified = await reauth.auth.signInWithPassword({
        email: user.email,
        password,
      });
      if (verified.error?.status === 429)
        return reply(429, "Please wait before trying again.");
      if (verified.error || verified.data.user?.id !== user.id)
        return reply(403, "Account verification failed.");
      // Only derive the target from the verified caller. Database FKs cascade
      // account-owned records; shared OAuth client registrations are retained.
      const deletion = await deps.admin().auth.admin.deleteUser(user.id, false);
      if (deletion.error) return reply(503, "Deletion could not be confirmed.");
      return reply(200, "Account deleted.");
    } catch {
      return reply(503, "Deletion could not be confirmed.");
    } finally {
      if (reauth) await reauth.auth.signOut({ scope: "local" }).catch(() => {});
    }
  };
}
