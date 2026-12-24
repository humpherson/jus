import { loadMcpConfig } from "../../../mcp/auth.ts";
import { createMcpHandler } from "../../../mcp/server.ts";
import widget from "./widget.generated.ts";

// Keep all secrets inside the Edge Function runtime. The frontend never imports
// this entrypoint. Standard token verification is performed inside the handler.
const runtime = (
  globalThis as unknown as {
    Deno: {
      env: { get: (key: string) => string | undefined };
      serve: (handler: (request: Request) => Promise<Response>) => void;
    };
  }
).Deno;
const config = loadMcpConfig((key) => runtime.env.get(key));
runtime.serve(createMcpHandler(config, widget));
