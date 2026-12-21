import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { format } from "prettier";
import { favicons } from "favicons";
import sharp from "sharp";
import { Builder, parseStringPromise } from "xml2js";

const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[character],
  );

export function validateBrand(brand) {
  for (const field of [
    "name",
    "tagline",
    "description",
    "logoPath",
    "headline",
  ]) {
    if (typeof brand[field] !== "string" || !brand[field].trim())
      throw new Error(`Brand configuration needs a non-empty ${field}.`);
  }
  for (const field of [
    "themeColor",
    "accentColor",
    "wordmarkColor",
    "wordmarkAccentColor",
    "textColor",
    "mutedColor",
  ]) {
    if (!/^#[0-9a-f]{6}$/i.test(brand[field]))
      throw new Error(`Brand ${field} must be a six-digit hex colour.`);
  }
  const canonical = new URL(brand.siteUrl);
  if (
    canonical.protocol !== "https:" ||
    canonical.username ||
    canonical.password ||
    canonical.search ||
    canonical.hash
  )
    throw new Error(
      "Use a public HTTPS site URL without credentials, query or fragment.",
    );
  if (
    !/^[\w./-]+\.svg$/.test(brand.logoPath) ||
    brand.logoPath.startsWith("/") ||
    brand.logoPath.split("/").includes("..")
  )
    throw new Error(
      "logoPath must point to an SVG inside public/, for example brandmark.svg.",
    );
  return canonical;
}

// Preserve arbitrary SVG geometry/viewBox. An explicitly labelled decorative
// background can be omitted from the monochrome pinned-tab silhouette.
export async function pinnedTabSvg(master) {
  const document = await parseStringPromise(master);
  const paint = (value) =>
    value === "none" || value === "transparent" ? value : "#000000";
  const style = (value) =>
    value.replace(
      /\b(fill|stroke|stop-color|color)\s*:\s*([^;}]+)/gi,
      (_, property, value) => `${property}:${paint(value.trim())}`,
    );
  function monochrome(node) {
    if (typeof node !== "object" || node === null) return node;
    if (node.$?.id === "brand-background") return null;
    if (node.$)
      for (const key of Object.keys(node.$)) {
        if (["fill", "stroke", "stop-color", "color"].includes(key))
          node.$[key] = paint(node.$[key]);
        if (key === "style") node.$[key] = style(node.$[key]);
      }
    for (const [key, value] of Object.entries(node)) {
      if (key === "$") continue;
      if (key === "style" && Array.isArray(value))
        node[key] = value.map((rule) =>
          typeof rule === "string" ? style(rule) : rule,
        );
      else if (Array.isArray(value))
        node[key] = value.map(monochrome).filter((value) => value !== null);
      else if (typeof value === "object") node[key] = monochrome(value);
    }
    return node;
  }
  return new Builder({ headless: true }).buildObject(monochrome(document));
}

export function shareText(brand) {
  const hasDot = brand.name.endsWith(".");
  const name = hasDot ? brand.name.slice(0, -1) : brand.name;
  return {
    wordmark: `<span foreground="${brand.wordmarkColor}">${escape(name)}</span>${hasDot ? `<span foreground="${brand.wordmarkAccentColor}">.</span>` : ""}`,
    tagline: `<span foreground="${brand.textColor}">${escape(brand.tagline)}</span>`,
    headline: `<span foreground="${brand.mutedColor}">${escape(brand.headline)}</span>`,
  };
}

export async function socialCard(brand, logo) {
  const text = shareText(brand);
  async function label(markup, font, width, height) {
    const rendered = await sharp({ text: { text: markup, font, rgba: true } })
      .png()
      .toBuffer();
    return sharp(rendered)
      .resize({ width, height, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer({ resolveWithObject: true });
  }
  const wordmark = await label(text.wordmark, "Arial Bold 112", 750, 130);
  const tagline = await label(text.tagline, "Arial 46", 960, 100);
  const headline = await label(text.headline, "Arial 25", 960, 60);
  const mark = await sharp(logo)
    .resize(150, 150, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
  const left = Math.round((1200 - 150 - 20 - wordmark.info.width) / 2);
  return sharp({
    create: {
      width: 1200,
      height: 630,
      channels: 4,
      background: brand.themeColor,
    },
  })
    .composite([
      { input: mark, left, top: 135 },
      {
        input: wordmark.data,
        left: left + 170,
        top: Math.round(210 - wordmark.info.height / 2),
      },
      {
        input: tagline.data,
        left: Math.round((1200 - tagline.info.width) / 2),
        top: Math.round(347 - tagline.info.height / 2),
      },
      {
        input: headline.data,
        left: Math.round((1200 - headline.info.width) / 2),
        top: Math.round(419 - headline.info.height / 2),
      },
    ])
    .png()
    .toBuffer();
}

export async function generateBrandAssets({
  root = new URL("../", import.meta.url),
  quiet = false,
} = {}) {
  const brand = JSON.parse(
    await readFile(new URL("brand.config.json", root), "utf8"),
  );
  const canonical = validateBrand(brand);
  const output = new URL("public/", root);
  const master = await readFile(new URL(brand.logoPath, output));
  // A content-derived version refreshes browser/social image URLs after rebranding.
  const version = createHash("sha256")
    .update(JSON.stringify(brand))
    .update(master)
    .digest("hex")
    .slice(0, 12);
  const versioned = (path) => `${path}?v=${version}`;
  const title = `${brand.name} — ${brand.tagline}`;
  const shareAlt = `${brand.name} brandmark and wordmark with the tagline ${brand.tagline}.`;
  const socialUrl = versioned(new URL("social-card.png", canonical).href);
  const source = await sharp(master, { density: 768 })
    .resize(1024, 1024, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
  const maskable = await sharp(source)
    .flatten({ background: brand.themeColor })
    .png()
    .toBuffer();
  // Prepare all assets before writing, so invalid configuration or artwork fails early.
  const [response, pinned, card] = await Promise.all([
    favicons(source, {
      path: "/",
      appName: brand.name,
      appShortName: brand.name,
      appDescription: brand.tagline,
      lang: "en-GB",
      background: brand.themeColor,
      theme_color: brand.themeColor,
      display: "browser",
      start_url: "/",
      scope: "/",
      manifestMaskable: maskable,
      cacheBustingQueryParam: `v=${version}`,
      files: { android: { manifestFileName: "site.webmanifest" } },
      icons: {
        favicons: true,
        android: ["android-chrome-192x192.png", "android-chrome-512x512.png"],
        appleIcon: ["apple-touch-icon.png"],
        windows: ["mstile-150x150.png"],
        appleStartup: false,
        yandex: false,
      },
    }),
    pinnedTabSvg(master),
    socialCard(brand, source),
  ]);
  const indexPath = new URL("index.html", root);
  const html = await readFile(indexPath, "utf8");
  const marker =
    /<!-- brand:metadata:start -->[\s\S]*?<!-- brand:metadata:end -->/;
  if (!marker.test(html))
    throw new Error("Missing brand metadata markers in index.html.");
  const asset = (path) => escape(versioned(`%BASE_URL%${path}`));
  const head = `<!-- Generated by npm run icons from brand.config.json and its logoPath. -->
    <title>${escape(title)}</title>
    <meta name="application-name" content="${escape(brand.name)}" />
    <meta name="brand-asset-version" content="${version}" />
    <meta name="description" content="${escape(brand.description)}" />
    <meta name="theme-color" content="${brand.themeColor}" />
    <meta name="apple-mobile-web-app-title" content="${escape(brand.name)}" />
    <meta name="msapplication-TileColor" content="${brand.themeColor}" />
    <meta name="msapplication-config" content="${asset("browserconfig.xml")}" />
    <link rel="canonical" href="${escape(canonical.href)}" />
    <link rel="icon" href="${asset("favicon.ico")}" sizes="16x16 24x24 32x32 48x48 64x64" />
    <link rel="icon" type="image/svg+xml" href="${asset("favicon.svg")}" sizes="any" />
    <link rel="icon" type="image/png" href="${asset("favicon-32x32.png")}" sizes="32x32" />
    <link rel="apple-touch-icon" href="${asset("apple-touch-icon.png")}" sizes="180x180" />
    <link rel="mask-icon" href="${asset("safari-pinned-tab.svg")}" color="${brand.accentColor}" />
    <link rel="manifest" href="${asset("site.webmanifest")}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${escape(brand.name)}" />
    <meta property="og:locale" content="en_GB" />
    <meta property="og:title" content="${escape(title)}" />
    <meta property="og:description" content="${escape(brand.description)}" />
    <meta property="og:url" content="${escape(canonical.href)}" />
    <meta property="og:image" content="${escape(socialUrl)}" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${escape(shareAlt)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escape(title)}" />
    <meta name="twitter:description" content="${escape(brand.description)}" />
    <meta name="twitter:image" content="${escape(socialUrl)}" />
    <meta name="twitter:image:alt" content="${escape(shareAlt)}" />`;
  await mkdir(output, { recursive: true });
  for (const file of [...response.images, ...response.files])
    await writeFile(new URL(file.name, output), file.contents);
  await writeFile(new URL("favicon.svg", output), master);
  await writeFile(new URL("safari-pinned-tab.svg", output), pinned);
  await writeFile(new URL("social-card.png", output), card);
  await writeFile(
    indexPath,
    await format(
      html.replace(
        marker,
        `<!-- brand:metadata:start -->\n${head}\n<!-- brand:metadata:end -->`,
      ),
      { parser: "html" },
    ),
  );
  if (!quiet)
    console.log(
      `Updated icons, share image and static metadata for ${brand.name} (${canonical.origin}). No deployment performed.`,
    );
  return { version, imageCount: response.images.length };
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
)
  await generateBrandAssets();
