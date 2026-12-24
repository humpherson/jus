import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync, strFromU8 } from "fflate";
import { packagePlugin, readiness } from "../scripts/package-plugin.mjs";

test("plugin packages contain only allowlisted public files and block incomplete release metadata", async () => {
  const dir = await mkdtemp(join(tmpdir(), "jus-plugin-"));
  try {
    for (const p of ["plugin", "public"]) await mkdir(join(dir, p));
    for (const name of [
      "plugin.json",
      "mcp.json",
      "README.md",
      "review-cases.json",
    ])
      await writeFile(
        join(dir, "plugin", name),
        await readFile(`plugin/${name}`),
      );
    await writeFile(
      join(dir, "public", "brandmark.svg"),
      await readFile("public/brandmark.svg"),
    );
    const config = JSON.parse(await readFile("release.config.json", "utf8"));
    await writeFile(join(dir, "release.config.json"), JSON.stringify(config));
    await writeFile(
      join(dir, "brand.config.json"),
      await readFile("brand.config.json"),
    );
    await writeFile(join(dir, ".env.local"), "NEVER_PACKAGE_THIS");
    const root = pathToFileURL(dir + "/");
    assert.ok(readiness(config).length);
    await assert.rejects(packagePlugin({ root }), /Submission is blocked/);
    const draft = await packagePlugin({ root, draft: true });
    const files = unzipSync(await readFile(draft.target));
    assert.ok(files["DRAFT-NOT-FOR-SUBMISSION.txt"]);
    assert.ok(
      !Object.keys(files).some(
        (name) => name.includes("env") || name.includes("SECURITY"),
      ),
    );
    assert.ok(
      !Object.values(files).some((bytes) =>
        strFromU8(bytes).includes("NEVER_PACKAGE_THIS"),
      ),
    );
    const complete = {
      ...config,
      publisherName: "Test publisher",
      supportEmail: "support@example.com",
      privacyApproved: true,
      mcpDomainVerified: true,
      termsUrl: "https://example.com/terms",
      listingCategory: "Productivity",
      oauthClientId: "10000000-0000-4000-8000-000000000001",
      oauthIssuer: "https://test.supabase.co/auth/v1",
    };
    const unverifiedDomain = { ...complete, mcpDomainVerified: false };
    await writeFile(
      join(dir, "release.config.json"),
      JSON.stringify(unverifiedDomain),
    );
    await assert.rejects(
      packagePlugin({ root }),
      /MCP-host domain verification/,
    );
    await writeFile(join(dir, "release.config.json"), JSON.stringify(complete));
    const release = unzipSync(
      await readFile((await packagePlugin({ root })).target),
    );
    assert.deepEqual(
      Object.keys(release).sort(),
      [
        "README.md",
        "assets/brandmark.svg",
        "mcp.json",
        "plugin.json",
        "review-cases.json",
      ].sort(),
    );
    assert.equal(
      JSON.parse(strFromU8(release["mcp.json"])).mcpServers.jus.url,
      complete.mcpResource,
    );
    assert.equal(
      JSON.parse(strFromU8(release["mcp.json"])).mcpServers.jus.extensions[
        "com.openai"
      ].auth.client.clientId,
      complete.oauthClientId,
    );
    const listing = JSON.parse(strFromU8(release["plugin.json"])).extensions[
      "com.openai"
    ];
    assert.equal(
      listing.interface.privacyPolicyURL,
      "https://poshgravy.com/privacy/",
    );
    assert.equal(listing.interface.websiteURL, "https://poshgravy.com");
    assert.equal(
      listing.interface.supportURL,
      "https://poshgravy.com/support/",
    );
    assert.equal(listing.interface.termsOfServiceURL, complete.termsUrl);
    assert.equal(listing.review.test_cases.positive.length, 6);
    assert.ok(listing.review.test_cases.negative.length >= 3);
    assert.equal(listing.interface.composerIcon, "./assets/brandmark.svg");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
