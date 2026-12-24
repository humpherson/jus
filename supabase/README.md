# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

jus. includes the initial journal migration and a separate MCP migration
(`202612230001_mcp.sql`). The current MCP target is a private ChatGPT connection
through this project's default Supabase function URL; public publishing is deferred.
The migration and local config are source configuration, not evidence that hosted
OAuth or the function has been activated. Operational setup and verification are
recorded in the local, Git-ignored `docs/MCP_HANDOVER.md`.

Build the confirmation resource with `npm run mcp:build` before deploying
`jus-mcp`. Add only the five `JUS_` settings in `functions/.env.example` as hosted
custom secrets; Supabase supplies its built-in credentials. Application, function
and database deployments are separate steps requiring the owner's approval.

[Supabase](https://supabase.com) is an open source Postgres development platform.
