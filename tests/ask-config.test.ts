import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it.each([
  { workspace: undefined, generation: undefined, enabled: false },
  { workspace: "true", generation: undefined, enabled: false },
  { workspace: undefined, generation: "true", enabled: false },
  { workspace: "false", generation: "true", enabled: false },
  { workspace: "true", generation: "false", enabled: false },
  { workspace: "true", generation: "TRUE", enabled: false },
  { workspace: "true", generation: "true", enabled: true },
])(
  "requires explicit workspace and generation activation: %j",
  async ({ workspace, generation, enabled }) => {
    vi.resetModules();
    vi.stubEnv("VITE_ASK_ENABLED", workspace);
    vi.stubEnv("VITE_ASK_GENERATION_ENABLED", generation);
    // A real deployment is independent of the synthetic test origin and mode.
    vi.stubEnv("MODE", "production");
    vi.stubEnv("VITE_SUPABASE_URL", "https://bcdpqqqrdxqrwtudepjm.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
    const config = await import("../src/ask/api");
    expect(config.askEnabled).toBe(workspace === "true");
    expect(config.generationEnabled).toBe(enabled);
  },
);
