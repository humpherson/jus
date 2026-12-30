import { expect, it } from "vitest";
import { contentSecurityPolicy, securityHeaders } from "../security-policy";

it("restricts connections to the configured origin and never allows inline scripts or eval", () => {
  const policy = contentSecurityPolicy("https://example.supabase.co/path");
  expect(policy).toContain("connect-src 'self' https://example.supabase.co;");
  expect(policy).toContain("script-src 'self';");
  expect(policy).not.toContain("unsafe-eval");
  expect(policy).toContain("object-src 'none'");
  expect(policy).toContain("base-uri 'none'");
  expect(policy).toContain("form-action 'self'");
  expect(policy).toContain("frame-src 'self'");
  expect(policy).not.toContain("frame-ancestors");
  expect(contentSecurityPolicy()).toContain("connect-src 'self';");
  expect(contentSecurityPolicy("http://127.0.0.1:54321")).toContain(
    "http://127.0.0.1:54321",
  );
});

it("scopes the relaxed execution policy only to the trusted envelope", () => {
  const headers = securityHeaders("https://example.supabase.co", true);
  expect(headers["Content-Security-Policy"]).toContain("frame-src 'none'");
  expect(headers["Content-Security-Policy"]).not.toContain(
    "unsafe-inline'; style-src",
  );
  expect(headers["Content-Security-Policy"]).toContain("connect-src 'none'");
  expect(headers["Content-Security-Policy"]).toContain("form-action 'none'");
  expect(headers["Content-Security-Policy"]).toContain(
    "frame-ancestors 'self'",
  );
  expect(headers["X-Frame-Options"]).toBe("SAMEORIGIN");
  expect(securityHeaders()["Content-Security-Policy"]).not.toContain(
    "script-src 'self' 'unsafe-inline'",
  );
});

it.each([
  "javascript:alert(1)",
  "http://example.com",
  "https://user:password@example.com",
])("rejects unsafe policy origins: %s", (origin) =>
  expect(() => contentSecurityPolicy(origin)).toThrow(),
);

it("exports framing and other HTTP protections without implying meta support", () => {
  const headers = securityHeaders("https://example.supabase.co");
  expect(headers["Content-Security-Policy"]).toContain(
    "frame-ancestors 'none'",
  );
  expect(headers["X-Frame-Options"]).toBe("DENY");
  expect(headers["X-Content-Type-Options"]).toBe("nosniff");
  expect(headers["Referrer-Policy"]).toBe("no-referrer");
  expect(headers["Permissions-Policy"]).toBe(
    "camera=(), microphone=(), geolocation=()",
  );
  expect(headers["Strict-Transport-Security"]).toBe("max-age=31536000");
});
