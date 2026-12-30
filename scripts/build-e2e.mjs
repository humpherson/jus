import { spawnSync } from "node:child_process";
import { e2eEnvironment } from "../e2e-config.ts";

const result = spawnSync(
  process.platform === "win32" ? "npm.cmd" : "npm",
  ["run", "build", "--", "--mode=e2e"],
  { stdio: "inherit", env: { ...process.env, ...e2eEnvironment } },
);
process.exit(result.status ?? 1);
