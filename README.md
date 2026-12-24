# jus.

A little time for jus.

Private daily reflection through a green, amber and red monthly mosaic.
The website is hosted on GitHub Pages. The ChatGPT MCP integration is in development
for private connection testing; public directory publishing is deferred.

## Run locally

Use Node 24 (`nvm use`) and `npm ci`.

```sh
cp .env.example .env.local
# Set the development URL and PUBLIC publishable/anon key.
npm run dev
```

Normal mode requires valid Supabase client configuration. Missing or invalid values
show a configuration screen, never example entries. New accounts start empty.
Never supply a service-role or secret key to a Vite variable.

```sh
npm run dev:demo      # Explicit examples, held in memory and reset on reload
npm run build        # TypeScript + normal account bundle
npm run build:demo   # Explicit example bundle; do not deploy as the production app
npm run preview
```

The original renderer is preserved only in `prototype-preview/`.

```sh
python3 -m http.server 8080 --directory prototype-preview
```

## Page URLs and authentication

| URL                | Page or action                                                 |
| ------------------ | -------------------------------------------------------------- |
| `/`                | My days; the landing page after a fresh sign-in                |
| `/trends`          | Trends                                                         |
| `/notes`           | Notes                                                          |
| `/sign-out`        | Clears the session, then replaces the URL with `/sign-in`      |
| `/sign-in`         | Sign in                                                        |
| `/sign-up`         | Create an account                                              |
| `/forgot-password` | Request a recovery email                                       |
| `/reset-password`  | Set a new password with a valid authenticated/recovery session |
| `/oauth/consent`   | Sign in and review a ChatGPT account-connection request        |
| `/connections`     | Authenticated management of connected apps                     |
| `/privacy`         | Public journal/ChatGPT data-handling information               |
| `/support`         | Public support contact information                             |

Navigation uses React Router links, with active-page styling and browser back/forward
support. An existing session restores the requested journal page after reload.
A signed-out visitor opening a private URL is redirected to `/sign-in`; signing in
then lands on My days. The integration handoff preserves a valid OAuth request or
the fixed Connected apps destination through sign-in. Auth refresh events do not
move the user away from their page.
The sign-out route hides private content before waiting for the SDK and offers Retry
if logout fails. Journal notes and passwords are not placed in navigation URLs;
OAuth consent uses a bounded `authorization_id` parameter.

Vite development and preview servers support these SPA URLs. The chosen production
host must serve `index.html` for application routes such as `/notes` and `/trends`
while preserving the requested URL and serving static assets normally. Verify this
rewrite behavior during staging; no hosting or Supabase auth settings are changed
by this routing update. Confirmation/recovery callbacks still return to the configured
app base URL, which routes valid recovery sessions to `/reset-password`.

## Verification

```sh
npm run check        # MCP build/Deno check, types, lint, tests, branding, ZIP tests, app build
npx playwright install chromium
npm run test:e2e     # Local demo, synthetic auth/card flows, six widths, keyboard and axe
npm run format:check
npm run test:dates   # Date logic in four device timezones
npm run test:db      # Disposable local PostgreSQL 16+ security checks
```

Ordinary browser tests combine explicit demo data with synthetic production
auth/consent/card fixtures; they do not establish hosted OAuth or real ChatGPT
operation. The separately invoked live runner verifies hosted auth/journal/RLS
with disposable accounts; real email delivery remains pending.
See [the plan/audit](docs/DEVELOPMENT_PLAN.md) for progress and release blockers,
[database setup](docs/SUPABASE.md) for migration/security verification and
[verification evidence](docs/VERIFICATION.md) for exact current results.

## Source map

- `src/App.tsx`: authentication boundary, session lifecycle, explicit demo gate.
- `src/components/`: mobile/desktop shell, monthly mosaic, trends, notes, auth, modal.
- `src/domain/journal.ts`: dates, validation, periods and descriptive analytics.
- `src/data/`: Supabase client and bounded repositories; isolated in-memory demo.
- `src/hooks/useToday.ts`: midnight/focus date refresh.
- `supabase/migrations/`: versioned SQL; journal and delegated MCP permissions.
- `mcp/`: server, journal tools, caller-scoped data access and confirmation card.
- `supabase/functions/jus-mcp/`: Edge entrypoint and generated card bundle.
- `plugin/`: future public submission templates; not needed for a private connection.
- `prototype-preview/`: immutable visual/behavior reference.

No private notes go to localStorage, telemetry, URLs or console logs in application
code. Supabase stores session credentials for session restoration; shared-device
users should sign out. No offline support or automatic guest-data migration.
Accounts use a stable timezone detected on first journal access, retained while
travelling. Server policies and the app use this timezone; historical entries stay
calendar dates. There is no timezone-change
or offline-sync feature in this milestone.

`npm run test:live -- PROJECT_REF` is a separately authorized remote-write tool
that creates/deletes disposable accounts and verifies hosted RLS, auth, recovery
and journal flows. Select an approved isolated staging target; do not treat earlier
development approval as permission to run it against the now-live website project.
It requires local Supabase CLI login/link and port 5173 to be free. Read the
[remote-write and credential handling details](docs/SUPABASE.md) before running it.

## Brand icons and share metadata

Branding updates from `brand.config.json` and the SVG master at
`public/brandmark.svg`. `npm run icons` regenerates all favicons, device icons,
social-share images and metadata; builds do this automatically. The app wordmark,
tagline and headings also read the same configuration.

To update the brand:

1. Edit `name`, `tagline` and any other public copy in `brand.config.json`.
2. Replace the SVG master, or set `logoPath` to another SVG path inside `public/`.
3. Run `npm run icons` to preview the generated outputs.

```sh
npm run icons
```

`npm run dev`, `npm run dev:demo`, `npm run build` and `npm run build:demo` also
regenerate assets automatically, so a normal build includes the latest branding.
Do not hand-edit the generated metadata block or icon files.

The generator uses `favicons` and `sharp` to update:

- SVG and ICO favicons, plus 16/32/48 px PNG fallbacks.
- Apple touch, Android/home-screen and maskable icons.
- Safari pinned-tab SVG and Windows tile/browser configuration.
- `site.webmanifest` (browser mode; no service worker or offline functionality).
- A 1200×630 share card, with the configured name, tagline and headline. Text is
  measured and fitted to its available area; a trailing dot is accented only when
  it is actually part of the configured name.
- Static title, description, canonical, theme/device tags, Open Graph and Twitter/X
  metadata, including automatically derived image alt text.

Non-square SVGs are contained without cropping. The monochrome pinned-tab variant
retains the SVG's own geometry and viewBox. Optionally label a purely decorative
background element `id="brand-background"` to omit it from that silhouette.
Check the generated artwork after replacing a logo, particularly small icons and
monochrome/maskable variants.

A content-derived version updates image, favicon and manifest URLs when the logo or
configuration changes. Social platforms may still need their page preview cache
refreshed after deployment. Commit the configuration, SVG master and generated files.
There is no need to rename internal package/database identifiers for a public rebrand.

`npm run test:branding` exercises a different app name/strapline, special characters,
a wide replacement SVG, long-name fitting, repeatable generation and changed image
URLs. Browser checks verify delivery without executing React. Local metadata points
to the configured public domain; actual social previews require an approved HTTPS
deployment there. Generation does not publish anything, alter Supabase callbacks,
or read private journal entries.

When the archived `prototype-preview/` and internal `docs/` are excluded from a
public checkout, the archive-only browser test is explicitly skipped and formatting
still checks the available project files. Production asset and journal checks remain active.

Sign out acts immediately: desktop places it in the main navigation with a log-out
icon; small screens show the same icon and a text link at the top right. There is
no account dialog, and the mobile bottom bar retains My days, Trends and Notes.

## GitHub Pages deployment (poshgravy.com)

Pages is configured with **GitHub Actions** as its source and `poshgravy.com`
as its custom domain. Successful CI runs for pushes to `main` automatically trigger
deployment. Pull requests, other branches, failed/cancelled CI and weekly scheduled
checks do not publish. Once these changes are on `main`:

1. In **Settings → Secrets and variables → Actions → Variables**, add repository
   variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for the intended
   live Supabase project. These are public frontend values; never supply a
   service-role key, database password or connection string. The local `.env.local`
   file is ignored and is not available to Actions.
2. Set Supabase Auth's Site URL to `https://poshgravy.com` and allow
   `https://poshgravy.com/` for confirmation and recovery callbacks. Verify email
   confirmation and recovery on the final domain. This workflow does not change
   Supabase, DNS or GitHub repository settings.
3. Enable **Enforce HTTPS** in Pages when available. Restrict the `github-pages`
   environment to `main`; add required reviewers if approval is needed for each release.
4. Push or merge changes to `main`. After CI passes, **Deploy GitHub Pages** builds
   the exact commit that passed checks and publishes it. Superseded commits are
   skipped if `main` has already moved on. The workflow must exist on the default
   branch for the automatic trigger to work.

For a manual release or retry, open **Actions → Deploy GitHub Pages → Run workflow**
and select `main`. Manual runs repeat CI before publishing. Other branches cannot
deploy. Existing environment approval rules still apply to automatic releases.

`npm run build:pages` builds with the root `/` base used by the custom domain,
then copies the public app shell into each known route directory. This supports
opening and reloading `/notes`, `/trends` and auth routes on static Pages hosting;
Pages may normalize these to trailing-slash URLs. No private content is generated
into those files. A `404.html` shell lets unknown URLs reach the router while
retaining an HTTP 404 status. The artifact contains `CNAME` and `.nojekyll`.
A new application route must also be added to `scripts/prepare-pages.mjs`.

After deployment, smoke-test sign-in, direct route reloads, sign-out, confirmation
and password recovery at `https://poshgravy.com`. To roll back, revert the release
commit on `main`; successful CI will deploy the revert automatically. Deployment
was not run as part of preparing this configuration.

## ChatGPT integration

The jus. MCP integration source is implemented for Supabase Edge Functions, with a small
confirmation card using MCP Apps. It supports requested entries and paginated
notes, the existing three trend periods, and previews for individual creates,
edits and deletions. Users approve each change in the card. The website adds
`/oauth/consent`, `/connections`, `/privacy` and `/support`; the journal layout and
main navigation are unchanged.

The website uses `https://poshgravy.com`. The configured MCP deployment target is
the project's default Supabase hostname:
`https://bcdpqqqrdxqrwtudepjm.supabase.co/functions/v1/jus-mcp`.
This target requires no custom-domain add-on or API DNS records. The endpoint's
deployment and authenticated operation still need hosted verification.

The current delivery target is a private custom MCP connection in ChatGPT;
public directory publishing is deferred. Add the server URL through ChatGPT's
custom MCP feature and configure the registered OAuth client there. Availability
depends on the account and workspace permissions. Public submission ZIPs and
MCP-host domain verification are future publication steps, rather than
prerequisites for this private connection. The Supabase migration, OAuth setup,
consent pages and authenticated hosted tests are still required. Private connection
availability is controlled by ChatGPT; it is not automatic access for every jus.
user. Each connected user signs in to jus. and consents to sharing requested data.

The integration retrieves requested entries and notes, and calculates only This
week, This month and Last 30 days trends. Older entries and notes remain available
through date lookup and pagination. It does not implement automated note-theme or
clinical analysis. Every create, edit and deletion requires a confirmation card.
Actual rendering and confirmation inside ChatGPT still require hosted testing.

```sh
npm run mcp:build       # Build the confirmation card; no deployment
npm run mcp:check       # Check the Edge entrypoint using Deno
npm run test:plugin    # Check the future public ZIP packager
```

For a later public submission, `npm run plugin:draft` creates a local review ZIP
under `.cache/`; `npm run plugin:package` enforces the public-release metadata
checks. These are optional preparation commands and do not create a private
ChatGPT connection. Do not set release approval flags to bypass their checks.

The backend is not activated or deployed by these commands or by the Pages
workflow. Publisher and support details are configured in `release.config.json`
as `posh gravy` and `support@poshgravy.com`. Public privacy copy, terms URL and
listing category still require review before any later public release. Do not
submit the source templates as a release package. The public release packager
keeps enforcing its publication prerequisites; `mcpDomainVerified` remains false
until that verification succeeds.
Keep backend configuration exclusively in the Edge Function environment;
`supabase/functions/.env.example` documents the variable names.

See [OpenAI's custom MCP setup guide](https://developers.openai.com/api/docs/guides/custom-mcp-server)
for the current ChatGPT connection flow.
