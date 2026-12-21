import { spawnSync } from "node:child_process";
for (const timezone of [
  "UTC",
  "Europe/London",
  "America/Los_Angeles",
  "Pacific/Apia",
]) {
  const result = spawnSync(
    process.execPath,
    [
      "node_modules/vitest/vitest.mjs",
      "run",
      "tests/domain.test.ts",
      "tests/today.test.tsx",
    ],
    { env: { ...process.env, TZ: timezone }, encoding: "utf8" },
  );
  if (result.status !== 0) {
    console.error(result.stdout, result.stderr);
    process.exit(1);
  }
  console.log(`PASS: date and rollover tests with device timezone ${timezone}`);
}
