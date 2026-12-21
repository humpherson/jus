// Static hosts may add a trailing slash to directory-backed SPA routes.
// Normalize comparisons without rewriting auth callback query strings/fragments.
export const routePath = (pathname: string) =>
  pathname.replace(/\/+$/, "") || "/";
