import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { JSDOM } from "jsdom";
import { generateBrandAssets, shareText } from "../scripts/generate-icons.mjs";

const defaults = JSON.parse(
  await readFile(new URL("../brand.config.json", import.meta.url), "utf8"),
);
test("changing the name, tagline and a differently shaped SVG updates every generated output", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "jus-rebrand-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = pathToFileURL(directory + "/");
  const config = {
    ...defaults,
    name: "Quiet & Kind",
    tagline: 'A moment <just> for "you"',
    logoPath: "replacement.svg",
  };
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 80" width="240" height="80"><rect id="brand-background" width="240" height="80" fill="white"/><circle cx="30" cy="40" r="16" fill="#00ff00"/><rect id="brand-symbol" x="180" y="20" width="40" height="40" fill="#ff0000"/></svg>';
  await mkdir(new URL("public/", root));
  await writeFile(new URL("public/replacement.svg", root), svg);
  await writeFile(new URL("brand.config.json", root), JSON.stringify(config));
  await writeFile(
    new URL("index.html", root),
    "<!doctype html><html><head><!-- brand:metadata:start --><!-- brand:metadata:end --></head><body></body></html>",
  );
  const first = await generateBrandAssets({ root, quiet: true });
  const html = await readFile(new URL("index.html", root), "utf8");
  const document = new JSDOM(html).window.document;
  assert.equal(document.title, `${config.name} — ${config.tagline}`);
  assert.equal(
    document.querySelector('meta[property="og:site_name"]').content,
    config.name,
  );
  assert.ok(
    document
      .querySelector('meta[property="og:image:alt"]')
      .content.includes(config.tagline),
  );
  assert.equal(
    JSON.parse(await readFile(new URL("public/site.webmanifest", root), "utf8"))
      .name,
    config.name,
  );
  assert.equal(
    await readFile(new URL("public/favicon.svg", root), "utf8"),
    svg,
  );
  const pinned = await readFile(
    new URL("public/safari-pinned-tab.svg", root),
    "utf8",
  );
  assert.ok(pinned.includes('viewBox="0 0 240 80"'));
  assert.ok(pinned.includes('id="brand-symbol"'));
  assert.ok(!pinned.includes("brand-background"));
  assert.ok(!pinned.includes("#ff0000"));
  assert.ok(shareText(config).wordmark.includes("Quiet &amp; Kind"));
  assert.ok(shareText(config).tagline.includes("&lt;just&gt;"));
  // Both ends of a wide logo survive square icon generation rather than being cropped.
  const { data, info } = await sharp(
    new URL("public/favicon-32x32.png", root).pathname,
  )
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const green = (16 * info.width + 4) * info.channels;
  const red = (16 * info.width + 27) * info.channels;
  assert.ok(data[green + 1] > 200 && data[green] < 50);
  assert.ok(data[red] > 200 && data[red + 1] < 50);
  const card = await readFile(new URL("public/social-card.png", root));
  const size = await sharp(card).metadata();
  assert.deepEqual([size.width, size.height], [1200, 630]);
  const repeated = await generateBrandAssets({ root, quiet: true });
  assert.equal(repeated.version, first.version);
  assert.equal(await readFile(new URL("index.html", root), "utf8"), html);
  const renamed = {
    ...config,
    name: "A considerably longer journal name",
    tagline: "A new line for a new name",
  };
  await writeFile(new URL("brand.config.json", root), JSON.stringify(renamed));
  const second = await generateBrandAssets({ root, quiet: true });
  assert.notEqual(second.version, first.version);
  assert.notDeepEqual(
    await readFile(new URL("public/social-card.png", root)),
    card,
  );
  assert.ok(
    (await readFile(new URL("index.html", root), "utf8")).includes(
      `?v=${second.version}`,
    ),
  );
  const beforeInvalid = await readFile(new URL("index.html", root), "utf8");
  await writeFile(
    new URL("brand.config.json", root),
    JSON.stringify({ ...renamed, tagline: "" }),
  );
  await assert.rejects(generateBrandAssets({ root, quiet: true }), /tagline/);
  assert.equal(
    await readFile(new URL("index.html", root), "utf8"),
    beforeInvalid,
  );
});
