import config from "../brand.config.json";

export const brand = config;
const assetVersion = document.querySelector<HTMLMetaElement>(
  'meta[name="brand-asset-version"]',
)?.content;
export const logoUrl = `${import.meta.env.BASE_URL}${brand.logoPath}${assetVersion ? `?v=${assetVersion}` : ""}`;
// Preserve the current accent dot, without adding punctuation to future names.
export const wordmark = brand.name.endsWith(".")
  ? { name: brand.name.slice(0, -1), accent: "." }
  : { name: brand.name, accent: "" };
