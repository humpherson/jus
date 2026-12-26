// OAuth requests may cross sign-in, but never provide a free-form return URL.
const settingsPaths = [
  "/settings",
  "/settings/password",
  "/settings/delete-account",
];
export function authorizationId(search: string): string | null {
  const params = new URLSearchParams(search);
  const ids = params.getAll("authorization_id");
  return ids.length === 1 && /^[A-Za-z0-9_-]{1,256}$/.test(ids[0])
    ? ids[0]
    : null;
}
export function integrationReturn(
  pathname: string,
  search: string,
): string | null {
  const id = authorizationId(search);
  if (id) return `/oauth/consent?authorization_id=${encodeURIComponent(id)}`;
  const target = pathname.replace(/\/+$/, "");
  const returnTo = new URLSearchParams(search).get("return_to");
  if (settingsPaths.includes(target)) return target;
  if (returnTo && settingsPaths.includes(returnTo)) return returnTo;
  if (
    pathname.replace(/\/+$/, "") === "/connections" ||
    new URLSearchParams(search).get("return_to") === "connections"
  )
    return "/connections";
  return null;
}
export function authQuery(search: string): string {
  const id = authorizationId(search);
  if (id) return `?authorization_id=${encodeURIComponent(id)}`;
  const returnTo = new URLSearchParams(search).get("return_to");
  if (returnTo && settingsPaths.includes(returnTo))
    return `?return_to=${encodeURIComponent(returnTo)}`;
  return new URLSearchParams(search).get("return_to") === "connections"
    ? "?return_to=connections"
    : "";
}
export function validOAuthRedirect(value: string, registered: string): boolean {
  try {
    const url = new URL(value),
      base = new URL(registered);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.hash &&
      url.origin === base.origin &&
      url.pathname === base.pathname &&
      [...base.searchParams].every(
        ([key, v]) => url.searchParams.get(key) === v,
      ) &&
      [...url.searchParams.keys()].every(
        (k) =>
          base.searchParams.has(k) ||
          [
            "code",
            "state",
            "iss",
            "error",
            "error_description",
            "error_uri",
          ].includes(k),
      )
    );
  } catch {
    return false;
  }
}
