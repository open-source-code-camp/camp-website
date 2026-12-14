# Open Source Code Camp

A Minecraft-inspired camp platform: original voxel landscapes, project discovery,
GitHub sign-in, proposal review, contribution tracking, and optional Starter Quests.

The week-one implementation uses React + Vite + TypeScript + Tailwind, a Node.js
caching and API server (`server/`), Supabase Auth/PostgreSQL, and a scheduled
GitHub Actions contribution sync. The existing domain placeholder directories are retained;
participant code stays in participants’ personal GitHub repositories...

## Run locally

Requires Node.js 24 and npm. From this directory:

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. Development defaults to an explicitly labeled
browser-local preview. For a preview build, copy `.env.example` to `.env.local`
or run `VITE_APP_MODE=preview npm run build`. Its six projects, contributors,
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

### 1. Database migrations

No Supabase project exists yet. In the organizer’s Supabase account, create a new
Free project, choose its region, and save its database password securely. Wait for
provisioning, then copy its project reference, Project URL, public publishable
(or legacy anon) key, and service-role secret from the project settings. The database
password and service-role key stay in the Node backend / GitHub Actions environment and
must never be placed in `VITE_*` frontend variables.

From this directory, use the Supabase CLI to apply **all** tracked migrations in
order (including `202612050002_read_models.sql`):

```sh
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

The migration starts registration **closed**. It creates three domains with twelve
slots each, verified-identity profile provisioning, SELECT-only browser grants,
RLS policies, review/audit records, rate limiting, and service-only transactional RPCs.
The files under `supabase/tests/` are destructive disposable-database fixtures;
never apply them to the camp project.

For the Node.js backend (`server/index.mjs`), configure these server environment variables
(in `.env.local` locally, or in your Node host's environment):

```dotenv
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
FRONTEND_URLS=https://YOUR_CAMP.pages.dev,http://localhost:5173,http://127.0.0.1:5173
# Optional read-only token for public GitHub API verification at a higher rate limit:
GITHUB_READ_TOKEN=
# Org slot provisioning, PR merging, collaborator maintain grants, and webhook verification:
GITHUB_ORG=open-source-code-camp
GITHUB_ORG_TOKEN=
GITHUB_WEBHOOK_SECRET=
```

Every write request is verified with Supabase Auth (`auth/v1/user`), checked against the
caller's verified GitHub profile and rate limit, and executed via service-role RPCs.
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

Copy `.env.example` to `.env.local`, switch explicitly to live mode, and set the
public frontend values:

```dotenv
VITE_APP_MODE=live
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY
```

Restart Vite after changing environment variables. `VITE_APP_MODE=live` never
falls back to sample data; a production build fails if the live configuration is
missing or invalid. Only `VITE_APP_MODE=preview` deliberately enables a preview
build. Use the public key only; never put the service-role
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

## Run and deploy with the Node caching backend

### Option A: Single Node.js service (serves both `dist/` and `/api/camp/*`)

Build the frontend and start the Node.js 24 caching backend:

```sh
npm run build
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co \
SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY \
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY \
FRONTEND_URLS=https://YOUR_CAMP_DOMAIN \
npm start
```

For local live-mode development, run the caching backend (`npm run start:server`) alongside
`npm run dev`; Vite proxies `/api/*` to `http://127.0.0.1:8787`.

### Option B: Separate static frontend (e.g. Cloudflare Pages) + Node backend

1. Deploy the Node backend (`npm run start:server`) with `SUPABASE_URL`,
   `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, optional `GITHUB_READ_TOKEN`,
   and `FRONTEND_URLS=https://YOUR_CAMP.pages.dev`.
2. Connect the static frontend to Cloudflare Pages (or any static host):
   - Framework: Vite / React.
   - Root directory: the directory containing this `package.json`.
   - Build command: `npm run build`.
   - Output directory: `dist`.
   - Node.js: 24.
   - Build variables: `VITE_APP_MODE=live`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`,
     and `VITE_API_BASE_URL=https://YOUR_NODE_BACKEND_URL`.

Add the frontend origin to the Node backend's `FRONTEND_URLS` and add its
`/auth/callback` URL to Supabase's redirect allowlist.
Keep the build output free of a top-level `404.html`; Pages' default SPA fallback
then supports direct links such as `/projects/PROJECT_ID`.

The generated site can also be checked with `npm run preview` after building.
Production account creation, OAuth setup, secret values, and a deployment have
to be completed in the organizer's accounts; this repository contains no credentials.

## Contribution synchronization

Keep this camp repository public to use free standard GitHub-hosted Actions runners.
Add these **repository Actions secrets**:

| Secret                      | Value                                               |
| --------------------------- | --------------------------------------------------- |
| `SUPABASE_URL`              | Live Supabase project URL                           |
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

Stars and open issues are cached in project records. Issues are counted from every
page of the open-issues endpoint with pull requests excluded; GitHub’s combined
`open_issues_count` field is not used. A real zero, an unknown count, and a disabled
issue tracker have different UI states. Each successful metadata snapshot is atomic.
A failed metadata refresh retains the previous counts and timestamp, and does not
block valid PR progress; a PR failure likewise does not discard fresh metadata.

PR checkpoints advance only after all pages and database writes succeed. A six-hour
overlap catches updates around the prior run; failures preserve the prior checkpoint
and statistics. Changing camp dates resets checkpoints for backfill, including when
an older job is still running. A 200-page safety limit fails visibly rather than
silently skipping history. No participant code is checked out or executed.

The admin screen shows per-project snapshots/errors, recent synchronization runs,
and paginated administrative activity. Raw `sync_runs` and `audit_logs` remain
restricted to administrators. Public health includes pending/failed counts and the
last **complete** run, rather than the newest timestamp of any one repository.
Camp-window changes invalidate that time; an approval or date change during a run
prevents it from being reported as complete.

The leaderboard includes registered camp GitHub accounts with at least one eligible
merge. Every eligible merge counts once, including on the author’s own project.
Numeric GitHub IDs preserve credit earned before registration or a username change.
Equal counts use ranks 1, 1, 3, with stable username/ID ordering. Domain filters affect
ranking; username search and 25-row pagination happen after ranking. Milestone badges
always use whole-camp totals. There are no XP weights or prize eligibility claims.

## Frontend/backend connections

The homepage keeps this order: hero and inventory → Three worlds → first-block CTA
→ featured projects → how it works → mentors → FAQ → footer.
The shared provider loads authentication and cached configuration via the `/api/camp/bootstrap`
caching proxy. Public reads (`get_home_summary`, `list_projects`, `get_project_details`,
`get_leaderboard`, `get_contributor`) route through the Node.js caching backend (`server/index.mjs`
and `server/handler.mjs`), which caches responses with TTL + stale-while-revalidate,
coalesces concurrent requests, and evaluates project and leaderboard searches in memory instead
of forwarding every search to Supabase. The browser also debounces live searches, caches reads
in memory, and filters cached catalogs locally before hitting the backend. Each page cancels
obsolete requests, supports section-level retry, refreshes on focus (after a cooldown), and
invalidates caches after writes.

| Surface                              | Read RPC                | Visibility / behavior                                 |
| ------------------------------------ | ----------------------- | ----------------------------------------------------- |
| Home counters, capacity, mentors     | `get_home_summary`      | Public aggregates                                     |
| Featured cards and project directory | `list_projects`         | Approved projects; domain, technology, search, paging |
| Project detail and merge history     | `get_project_details`   | RLS-visible project; paged history                    |
| Leaderboard                          | `get_leaderboard`       | Registered contributors; server-calculated ranks      |
| Contributor profile                  | `get_contributor`       | Canonical GitHub identity and paged history           |
| Builder’s hub                        | `get_my_dashboard`      | Signed-in caller’s projects, feedback, and history    |
| Mentor queue                         | `list_review_proposals` | Assigned domains, or administrator                    |
| Camp settings and monitoring         | `get_admin_overview`    | Administrator; profile search, sync runs, paged audit |

`POST /api/camp/write` in `server/write.mjs` handles `provision_slots`, `book_slot_pr`,
`sync_slots`, `sync_mentor_access`, `add_mentor_project`, `submit_project`,
`review_project`, `update_project`, `set_capacity`, `assign_mentor`, and `update_settings`,
invalidating cached reads upon success. Assigning a mentor adds them to the domain's
`<domain>-mentors` GitHub team (requiring **Organization → Members: Read and write** on
`GITHUB_ORG_TOKEN`) and grants `push` (write) access to all slot repositories in that
domain (falling back to direct repo collaborator invites if org team access is unavailable).
`POST /api/webhooks/github` handles merged `slot-allocation` pull requests directly from
GitHub, closing only competing `slot-allocation` PRs and granting GitHub `maintain`
collaborator access. There are no privileged direct browser writes. Starter inventory
interactions and optional reading progress stay browser-local. Repository metadata and
complete-run writes are service-role-only RPCs used by the scheduled job.

## Verification

```sh
npm test
VITE_APP_MODE=preview npm run build
```

UI tests exercise directory filtering, proposal submission → changes requested →
resubmission → approval → discovery, simulated contributions, badges, optional lessons,
access guards, and full-domain rejection. Sync tests cover verified merge eligibility,
pagination, overlap, retries, and backfill limits. Backend tests cover in-memory caching,
catalog filtering, auth boundaries, GitHub repository ownership verification, and cache
invalidation on writes.

Database checks need PostgreSQL 16+ and `psql`. They reset only a disposable database
named **oscc_test**; the runner refuses any other database name:

```sh
DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/oscc_test npm run test:db
```

They discover and apply every migration in filename order, emulate Supabase's auth roles and identity tables,
verify browser privileges and RLS, test mentor boundaries, self-review, feedback,
resubmission, rate limits, audit records, and contribution deduplication, and launch
two concurrent approval sessions for the final slot. Exactly one must succeed.
Read-model tests additionally cover server-side ranking and paging, pre-registration
credit, own-project merges, canonical identity, private workspace scopes, zero/disabled
metadata, and sync health. The GitHub CI workflow runs these against an isolated
PostgreSQL 16 container and builds explicitly in preview mode.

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
