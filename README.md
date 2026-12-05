# Open Source Code Camp

A Minecraft-inspired camp platform: original voxel landscapes, project discovery,
GitHub sign-in, proposal review, contribution tracking, and optional Starter Quests.

The week-one implementation uses React + Vite + TypeScript + Tailwind, Supabase
Auth/PostgreSQL/Edge Functions, and a scheduled GitHub Actions contribution sync.
The existing domain placeholder directories are retained; participant code stays
in participants’ personal GitHub repositories.

## Run locally

Requires Node.js 24 and npm. From this directory:

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. With no Supabase variables, the application enters
an explicitly labeled browser-local preview. Its six projects, contributors,
mentor, and activity are illustrative; they are never inserted into a live database.

To try the complete workflow:

1. Open **My camp / Enter the camp**, then **Explore preview workspace**.
2. Register a project using `https://github.com/you/your-project`.
3. Switch **View as** to **Mentor** and open **Mentor review**.
4. Request changes, switch back to Participant to revise, then approve as Mentor.
5. The approved project appears in the directory. **Simulate a merged PR** updates
   the preview profile, board, and badges.
6. Switch to Administrator to try capacities, camp dates, and mentor assignments.

Preview data is stored under `oscc-preview-v1` in localStorage. The reset control
restores the examples. Preview roles and simulated merges are unavailable in live mode.
Starter Quest reading progress is a separate optional browser-local checklist.

## Connect the live backend

### 1. Database and function

Create a Supabase Free project. Use the Supabase CLI to apply the tracked migration:

```sh
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
npx supabase functions deploy camp-api
```

The migration starts registration **closed**. It creates three domains with twelve
slots each, verified-identity profile provisioning, SELECT-only browser grants,
RLS policies, review/audit records, rate limiting, and service-only transactional RPCs.
Do not apply `supabase/tests/bootstrap.sql` or `supabase/tests/camp.sql` to production.

Create an ignored `.env.supabase` file containing:

```dotenv
FRONTEND_URLS=https://YOUR_CAMP.pages.dev,http://localhost:5173,http://127.0.0.1:5173
# Optional read-only token for public GitHub API verification at a higher rate limit:
GITHUB_READ_TOKEN=
```

Then set function secrets:

```sh
npx supabase secrets set --env-file .env.supabase
```

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by the Supabase function
environment. Every request is verified with `auth.getUser`; the function's gateway
JWT setting is intentionally disabled to support current asymmetric session tokens.
Only configured origins receive CORS access. The handler accepts no caller-supplied
actor identity or roles.

### 2. GitHub sign-in

Create a GitHub OAuth App for Supabase sign-in and enable GitHub under Supabase
Authentication → Providers. The GitHub OAuth authorization callback is:

```text
https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback
```

In Supabase Authentication → URL Configuration, set the production Site URL and
allow these application redirects:

```text
https://YOUR_CAMP.pages.dev/auth/callback
http://localhost:5173/auth/callback
http://127.0.0.1:5173/auth/callback
```

Copy `.env.example` to `.env.local` and set both public frontend values:

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY
```

Restart Vite after changing environment variables. The preview disappears when
the live backend is configured. Use the public key only; never put the service-role
key, OAuth secret, or GitHub token in a `VITE_` variable.

### 3. First administrator

Sign in once with the organizer's GitHub account to create its verified profile.
In the Supabase SQL editor, grant that exact account its initial role:

```sql
insert into public.user_roles(user_id, role)
select id, 'admin' from public.profiles
where lower(username) = lower('YOUR_ORGANIZER_GITHUB_USERNAME')
on conflict do nothing;
```

Refresh the application. Open **My camp → Camp settings** to configure UTC camp
dates, assign registered mentors, set domain capacities, and open registration.

## Deploy the frontend on Cloudflare Pages Free

Connect the camp repository to Cloudflare Pages using its Git integration:

- Framework: Vite / React.
- Root directory: the directory containing this `package.json`.
- Build command: `npm run build`.
- Output directory: `dist`.
- Node.js: 24.
- Build variables: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

Use the free `pages.dev` address. Add that exact origin to the function's
`FRONTEND_URLS` and its `/auth/callback` URL to Supabase's redirect allowlist.
Keep the build output free of a top-level `404.html`; Pages' default SPA fallback
then supports direct links such as `/projects/PROJECT_ID`.

The generated site can also be checked with `npm run preview` after building.
Production account creation, OAuth setup, secret values, and a deployment have
to be completed in the organizer's accounts; this repository contains no credentials.

## Contribution synchronization

Keep this camp repository public to use free standard GitHub-hosted Actions runners.
Add these **repository Actions secrets**:

| Secret | Value |
| --- | --- |
| `SUPABASE_URL` | Live Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Backend service-role key; never a frontend variable |

Enable **Sync contributions** on the default branch. It runs at minutes 17 and 47
of each hour and supports **Run workflow** for organizer-triggered recovery.
GitHub supplies `github.token` for public repository API reads. Schedule timing is
best effort, not a real-time guarantee. Public schedules may disable after 60 days
without repository activity; check workflow status before each camp edition.

The sync checks repository ID, personal ownership, and public visibility before
reading paginated closed PRs. Only actual human merges after project approval and
inside the configured camp period are credited. It retains GitHub IDs for authors
who have not yet signed in. Repeated runs upsert by repository ID + PR number.

Checkpoints advance only after all pages and database writes succeed. A six-hour
overlap catches updates around the prior run; failures preserve the prior checkpoint
and statistics. Changing camp dates resets checkpoints for backfill, including when
an older job is still running. A 200-page safety limit fails visibly rather than
silently skipping history. No participant code is checked out or executed.

The admin screen lists per-project sync times and failures. Detailed run records
are in `sync_runs`; privileged mutation history is in `audit_logs`, both restricted
to administrators. The public board displays sync timing and describes its statistics
as activity, without XP weights or prize eligibility claims.

## Verification

```sh
npm test
npm run test:edge
npm run build
```

UI tests exercise directory filtering, proposal submission → changes requested →
resubmission → approval → discovery, simulated contributions, badges, optional lessons,
access guards, and full-domain rejection. Sync tests cover verified merge eligibility,
pagination, overlap, retries, and backfill limits. The Edge Function is checked with Deno.

Database checks need PostgreSQL 16+ and `psql`. They reset only a disposable database
named **oscc_test**; the runner refuses any other database name:

```sh
DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/oscc_test npm run test:db
```

They apply the real migration, emulate Supabase's auth roles and identity tables,
verify browser privileges and RLS, test mentor boundaries, self-review, feedback,
resubmission, rate limits, audit records, and contribution deduplication, and launch
two concurrent approval sessions for the final slot. Exactly one must succeed.
The GitHub CI workflow runs these against an isolated PostgreSQL 16 container.

Before launch, use real organizer/test accounts to verify OAuth redirects, live
repository ownership checks, a complete approval, and a real merged PR appearing
after a manually triggered sync. Check mobile layouts and keyboard navigation in
a browser, review free-tier usage, and make an organizer-controlled database export.

## Deferred from the full V2 roadmap

GitHub App webhooks, a separate Express service, platform maintainer management,
advanced analytics, notifications, and quality-weighted/prize scoring are future work.
Owners and maintainers continue reviewing and merging on GitHub. Legacy email/password
accounts, Microsoft Learn completion, and last year's progress are not migrated.

Voxel project previews are implemented in `src/components/World.tsx`, and the original
SVG inventory sprites live in `src/components/PixelItem.tsx`. The landing-page campsite
illustration in `public/art/campground.png` comes from the user-supplied Stitch reference
archive; its HTML, external scripts, sample people, and fictional statistics are not used.
The starter inventory supports pointer selection, arrow keys, Home/End, and keys 1–7
while focused; each equipped tool links to a relevant camp destination. Featured projects
can be filtered by domain directly on the homepage. This presentation does not award
contribution credit. Fonts are self-hosted through the Pixelify Sans package. The repository's existing GPL-3.0 license is retained.
