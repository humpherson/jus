import {
  createRemoteJWKSet,
  jwtVerify,
  base64url,
  type JWTVerifyGetKey,
} from "jose";
import { z } from "zod";
import { JournalError } from "./core.ts";

export type McpConfig = {
  supabaseUrl: string;
  publishableKey: string;
  serviceKey: string;
  resource: string;
  issuer: string;
  clientId: string;
  ticketKey: Uint8Array;
  siteUrl: string;
};
export function loadMcpConfig(
  env: (key: string) => string | undefined,
): McpConfig {
  const required = (key: string) => {
    const value = env(key);
    if (!value || value.includes("YOUR-"))
      throw new Error(`Configure ${key} before starting MCP.`);
    return value;
  };
  const https = (value: string) => {
    const u = new URL(value);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.search ||
      u.hash
    )
      throw new Error(
        "Use HTTPS deployment URLs without credentials or queries.",
      );
    return u.href.replace(/\/$/, "");
  };
  const supabaseUrl = https(required("SUPABASE_URL"));
  const issuer = https(required("JUS_AUTH_ISSUER"));
  if (!new URL(issuer).pathname.endsWith("/auth/v1"))
    throw new Error(
      "Use the canonical Supabase Auth issuer ending in /auth/v1.",
    );
  const resource = https(required("JUS_MCP_RESOURCE"));
  const ticketKey = base64url.decode(required("JUS_MCP_TICKET_KEY"));
  if (ticketKey.length < 32)
    throw new Error("Use at least 32 random bytes for JUS_MCP_TICKET_KEY.");
  return {
    supabaseUrl,
    resource,
    issuer,
    siteUrl: https(env("JUS_SITE_URL") ?? "https://poshgravy.com"),
    publishableKey:
      env("SUPABASE_PUBLISHABLE_KEY") ?? required("SUPABASE_ANON_KEY"),
    serviceKey: required("SUPABASE_SERVICE_ROLE_KEY"),
    clientId: z.uuid().parse(required("JUS_MCP_CLIENT_ID")),
    ticketKey,
  };
}
export function tokenVerifier(
  config: McpConfig,
  key: JWTVerifyGetKey = createRemoteJWKSet(
    new URL(`${config.issuer}/.well-known/jwks.json`),
  ),
) {
  return async (token: string) => {
    try {
      const { payload } = await jwtVerify(token, key, {
        issuer: config.issuer,
        audience: config.resource,
        algorithms: ["ES256", "RS256"],
        requiredClaims: ["sub", "exp", "iat"],
        clockTolerance: 5,
      });
      if (
        payload.role !== "authenticated" ||
        payload.client_id !== config.clientId ||
        !z.uuid().safeParse(payload.jus_connection_version).success ||
        !z.uuid().safeParse(payload.sub).success
      )
        throw new Error();
      return {
        userId: payload.sub!,
        clientId: config.clientId,
        version: payload.jus_connection_version as string,
      };
    } catch {
      throw new JournalError(
        "unauthorized",
        "Reconnect your jus. account to continue.",
      );
    }
  };
}
