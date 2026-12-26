# jus.

A little time for jus.

This directory contains templates for a possible future public submission.
The current target is a private custom MCP connection; a ZIP is not required.
The server URL is:

`https://bcdpqqqrdxqrwtudepjm.supabase.co/functions/v1/jus-mcp`

The code supports connecting an existing jus. account to retrieve requested entries and notes, view
this week/this month/last 30 days statistics, and prepare individual check-in
creations, edits and deletions. A confirmation card must be approved before any
change is saved. Deployment, OAuth connection and the card's behaviour in ChatGPT
still require hosted verification. Private connections depend on ChatGPT account
and workspace permissions; they are not automatically distributed to all users.

The implemented website routes are https://poshgravy.com/connections/ for revocation,
https://poshgravy.com/privacy/ for data handling and https://poshgravy.com/support/
for support. Their presence in source does not establish that the latest routes
are deployed. Data already
shared in a ChatGPT conversation is not erased by disconnecting or deleting an
entry. jus. is a reflection tool, not clinical
advice or wellbeing monitoring.

Public publishing is deferred. Configure the private connection using the server
URL and a pre-registered confidential OAuth client. Publisher is `posh gravy`;
support contact is [support@poshgravy.com](mailto:support@poshgravy.com). See the
[current ChatGPT connection guide](https://developers.openai.com/api/docs/guides/custom-mcp-server).

`npm run plugin:draft` creates a review ZIP. `npm run plugin:package` requires the
public publisher/contact metadata, approved privacy copy, terms URL, listing
category, OAuth configuration and completed MCP-host verification in
`release.config.json`. Those gates apply to a future public release, not private
connection setup. Neither command publishes or deploys. OAuth secrets belong only
in the trusted connection setup; future reviewer credentials belong in the review
portal. Neither belongs in Git or the ZIP.
