export function contentSecurityPolicy(supabaseUrl?: string): string {
  let backend = "";
  if (supabaseUrl && !supabaseUrl.includes("YOUR-PROJECT")) {
    const url = new URL(supabaseUrl);
    if (
      url.username ||
      url.password ||
      (url.protocol !== "https:" &&
        !(
          url.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(url.hostname)
        ))
    )
      throw new Error(
        "Security policy requires an HTTPS backend or local development URL.",
      );
    backend = ` ${url.origin}`;
  }
  return [
    "default-src 'self'",
    "script-src 'self'",
    // Charts and brand colours use React style attributes; scripts stay strict.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self'",
    "font-src 'self'",
    `connect-src 'self'${backend}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-src 'none'",
  ].join("; ");
}

// These must be delivered by a server/CDN. GitHub Pages does not apply this
// object or a _headers file. Preview uses them to exercise the complete policy.
export function securityHeaders(supabaseUrl?: string): Record<string, string> {
  return {
    "Content-Security-Policy": `${contentSecurityPolicy(supabaseUrl)}; frame-ancestors 'none'`,
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    // Deliberately excludes includeSubDomains and preload.
    "Strict-Transport-Security": "max-age=31536000",
  };
}
