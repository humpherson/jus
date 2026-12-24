import { readFile, writeFile, mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { zipSync, strToU8 } from "fflate";

export function readiness(config) {
  const issues = [];
  if (!config.publisherName?.trim())
    issues.push("Return to publisher identity (owner deferred this).");
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.supportEmail ?? "") &&
    !/^https:\/\/[^\s]+$/.test(config.supportUrl ?? "")
  )
    issues.push("Return to public support contact (owner deferred this).");
  if (config.privacyApproved !== true)
    issues.push(
      "Owner review of privacy, data retention, support and audience policy is required.",
    );
  if (config.mcpDomainVerified !== true)
    issues.push(
      "Complete OpenAI MCP-host domain verification before public release.",
    );
  try {
    const terms = new URL(config.termsUrl);
    if (terms.protocol !== "https:" || terms.username || terms.password)
      throw new Error();
  } catch {
    issues.push(
      "Supply the owner-approved HTTPS terms of service URL for public MCP review.",
    );
  }
  if (!config.listingCategory?.trim())
    issues.push(
      "Choose an available listing category from the publisher dashboard.",
    );
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      config.oauthClientId ?? "",
    )
  )
    issues.push(
      "Register the ChatGPT OAuth client and supply its public client ID.",
    );
  try {
    const u = new URL(config.oauthIssuer);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !u.pathname.endsWith("/auth/v1")
    )
      throw new Error();
  } catch {
    issues.push("Supply the canonical Supabase Auth issuer (project domain).");
  }
  if (
    config.mcpResource !==
    "https://bcdpqqqrdxqrwtudepjm.supabase.co/functions/v1/jus-mcp"
  )
    issues.push("Use the reviewed Supabase MCP endpoint.");
  return issues;
}
export async function packagePlugin({
  root = new URL("../", import.meta.url),
  draft = false,
} = {}) {
  const read = async (name) => readFile(new URL(name, root));
  const config = JSON.parse(await read("release.config.json"));
  const brand = JSON.parse(await read("brand.config.json"));
  const issues = readiness(config);
  if (issues.length && !draft)
    throw new Error(`Submission is blocked:\n${issues.join("\n")}`);
  const manifest = JSON.parse(await read("plugin/plugin.json"));
  const mcp = JSON.parse(await read("plugin/mcp.json"));
  manifest.author = {
    name: config.publisherName || "CONFIGURE_BEFORE_SUBMISSION",
    ...(config.supportEmail ? { email: config.supportEmail } : {}),
    url: config.supportUrl || brand.siteUrl,
  };
  manifest.extensions["com.openai"].interface.developerName =
    manifest.author.name;
  manifest.extensions["com.openai"].interface.displayName = brand.name;
  manifest.extensions["com.openai"].interface.shortDescription = brand.tagline;
  if (config.termsUrl)
    manifest.extensions["com.openai"].interface.termsOfServiceURL =
      config.termsUrl;
  if (config.listingCategory)
    manifest.extensions["com.openai"].interface.category =
      config.listingCategory;
  const cases = JSON.parse(await read("plugin/review-cases.json"));
  manifest.extensions["com.openai"].review = {
    test_cases: cases.test_cases,
    commerce: false,
  };
  manifest.extensions["com.openai"].publication = {
    release_notes:
      "Initial release: requested journal records, calculated mood statistics and individually confirmed changes.",
  };
  const auth = mcp.mcpServers.jus.extensions["com.openai"].auth;
  if (config.oauthIssuer) {
    auth.authorizationUrl = `${config.oauthIssuer}/oauth/authorize`;
    auth.tokenUrl = `${config.oauthIssuer}/oauth/token`;
  }
  if (config.oauthClientId) auth.client.clientId = config.oauthClientId;
  mcp.mcpServers.jus.url = config.mcpResource;
  // Explicit allowlist: no source, env files, security docs, keys or reviewer logins.
  const files = {
    "plugin.json": strToU8(JSON.stringify(manifest, null, 2)),
    "mcp.json": strToU8(JSON.stringify(mcp, null, 2)),
    "README.md": await read("plugin/README.md"),
    "review-cases.json": await read("plugin/review-cases.json"),
    "assets/brandmark.svg": await read(`public/${brand.logoPath}`),
  };
  if (draft)
    files["DRAFT-NOT-FOR-SUBMISSION.txt"] = strToU8(
      issues.length
        ? issues.join("\n")
        : "Draft package. Hosted verification and owner publication approval remain required.",
    );
  const target = new URL(`.cache/jus-plugin${draft ? "-draft" : ""}.zip`, root);
  await mkdir(new URL(".cache/", root), { recursive: true });
  await writeFile(target, zipSync(files));
  return { target: target.pathname, issues };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const result = await packagePlugin({
      draft: process.argv.includes("--draft"),
    });
    console.log(
      `Created ${result.target}. No submission or deployment performed.`,
    );
    if (result.issues.length) console.log(result.issues.join("\n"));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Packaging failed.");
    process.exitCode = 1;
  }
}
