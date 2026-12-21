export function publicConfig(
  url?: string,
  key?: string,
): { url: string; key: string } | null {
  if (!url || !key || url.includes("YOUR-PROJECT") || key.includes("YOUR-"))
    return null;
  if (key.startsWith("sb_secret_")) return null;
  if (key.split(".").length === 3) {
    try {
      const payload = key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      if (JSON.parse(atob(payload)).role !== "anon") return null;
    } catch {
      return null;
    }
  } else if (!key.startsWith("sb_publishable_")) return null;
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== "https:" &&
      !(
        parsed.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(parsed.hostname)
      )
    )
      return null;
    return { url, key };
  } catch {
    return null;
  }
}
