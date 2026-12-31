<div align="center">

# <img src="apps/web/src/app/icon.svg" width="36" height="36" align="absmiddle" alt="" /> TideMeter

**Self-hosted web analytics without cookies**

TideMeter is an open-source alternative to Google Analytics for developers and small teams. Track traffic, custom events, and conversion funnels on your own server with PostgreSQL or ClickHouse.

[**Try the live demo**](https://demo.tidemeter.com) · [**Install with Docker**](#quick-start) · [Documentation](https://tidemeter.com/docs) · [Website](https://tidemeter.com)

[![MIT license](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/tidemeter/tidemeter)](https://github.com/tidemeter/tidemeter/releases/latest)
[![Docker pulls](https://img.shields.io/docker/pulls/tidemeter/tidemeter)](https://hub.docker.com/r/tidemeter/tidemeter)

<a href="https://demo.tidemeter.com">
  <img src="tidemeter-dashboard-screenshot.png" alt="TideMeter dashboard showing visitors and pageviews over 30 days, top pages, referrers, and countries" width="100%" />
</a>

</div>

The [demo](https://demo.tidemeter.com) opens **Demo Website** without signing in. Open **Goals** to compare signup rates by campaign, or **Funnels → Signup Flow** to see where visitors dropped off.

## Features

- Check the live visitor count and compare **website traffic** by channel, page, referrer, device or any of the five UTM tags.
- Mark deployments and campaigns with **chart notes** shared between Traffic and Goals.
- Pick **custom dates** and compare two periods in Traffic and Goals. Dates and filters follow you across reports for the same website.
- Compare **goal conversions** for an event or success page. See which sources gained or lost completions and inspect the visits behind them.
- Subscribe to **weekly email reports** and get notified when visitors reach selected goals.
- Save **segments** for your website and reuse them across traffic, goals, funnels, journeys and retention.
- Build **conversion funnels** from pageviews and custom events. Open the visits where people reached a step or dropped off.
- Follow **user journeys** one session at a time or measure retention for identified accounts by day, week, or month.
- Manage **multiple websites** with your team. Share a read-only dashboard with clients who don't have an account.
- Build custom reports with the [**REST API**](https://tidemeter.com/docs/api).

Filter the dashboard by a page to see its pageviews. Bounce rate, average duration and views per visit use the complete sessions that included a matching pageview.

Use **Traffic → Pages → Hostnames** to compare `example.com`, `app.example.com` and `docs.example.com` under one website ID. Select a hostname to filter the dashboard. TideMeter records the hostname from the validated browser origin. Public share links cannot request this breakdown.

### Privacy and cookieless tracking

The tracker sets no cookies and respects Do Not Track by default. Your server hashes the site ID, IP address, and browser user agent with a daily salt. Because the visitor ID changes each day, anonymous visits on different days count separately.

A session ends after **30 minutes of inactivity** or at midnight UTC. Each pageview or custom event restarts the timer. A campaign landing at 10:29 and a signup at 10:31 on another subdomain keep the same attribution when the website and visitor IDs match. Calling `identify()` alone does not extend a visit.

The static tracker and the collector strip common sensitive query parameters, including nested names like `contact[email]` and `contact.email`. They remove referrer queries and mask paths such as `/users/123` to `/users/:id`. Other query parameters stay visible unless you exclude them. Custom event properties require an explicit allowlist. Keep personal information out of titles, event names, allowed values and account IDs.

Under **Website Settings → General → Collection privacy**, personal site owners, team owners and global admins can add query names and path templates to the built-in and server exclusions. Each website can replace the server's event property list or clear it to drop every property. Team admins can edit general settings, public sharing and funnels. Team viewers have read-only access.

The collector applies built-in masks before custom masks on both tracker and direct API events. If filtering pushes a URL over 2,048 characters, the tracker drops the query and keeps the masked path when it fits. The browser sends the remaining URL and custom properties to the server without a separate settings request. Keep secrets out of the data you send.

To exclude your own visits from one website, open **Website Settings → General → Excluded IP addresses**, click **Add my IP**, then **Save Changes**. You can also enter IPv4 and IPv6 addresses or CIDR ranges, one per line. Everyone using a shared address is excluded. Update the list if your address changes. Use `EXCLUDED_IPS` to apply exclusions across all websites.

Exclusions affect future visits. To remove older data for one site, open **Website Settings → Danger Zone → Delete history** and confirm the exclusive UTC cutoff. This removes events, sessions and visitor identity links. Deleting a website leaves its analytics in the database, so use **Delete history** first if you want to remove older records. If you run multiple app replicas, let all replicas finish pending writes and retries before deleting history. Backups and proxy logs have their own retention policies.

To measure retention, call `window.tidemeter?.identify(accountId)` on each signed-in visit after the tracker loads. Use a stable internal ID. TideMeter groups accounts by their first matching pageview in the selected range. Anonymous visits and daily visitor IDs linked to multiple accounts on the same site are excluded.

## Quick start

### Run TideMeter with Docker

For a fresh local install, you'll need Docker, OpenSSL, and a Bash or Zsh terminal. Docker automatically selects the Linux AMD64 or ARM64 image from [Docker Hub](https://hub.docker.com/r/tidemeter/tidemeter). You can also [build from source with Docker Compose](#docker-compose).

Start PostgreSQL on a private Docker network. The named volume keeps your data when you replace the container. If you already have PostgreSQL, run only the network command and use your own connection string in the next step.

```bash
docker network create tidemeter
db_password=$(openssl rand -hex 32)

docker run -d --name tidemeter-db --network tidemeter \
  -v tidemeter-pgdata:/var/lib/postgresql/data \
  -e POSTGRES_USER=tidemeter \
  -e POSTGRES_PASSWORD="$db_password" \
  -e POSTGRES_DB=tidemeter \
  postgres:16-alpine
```

Wait for `docker exec tidemeter-db pg_isready -h 127.0.0.1 -U tidemeter` to report `accepting connections`. Start TideMeter in the **same terminal** so it can read `db_password`.

```bash
docker run -d --name tidemeter --network tidemeter \
  -p 127.0.0.1:3700:3000 \
  -e DATABASE_URL="postgresql://tidemeter:${db_password}@tidemeter-db:5432/tidemeter" \
  -e PAYLOAD_SECRET="$(openssl rand -hex 32)" \
  -e SESSION_SALT_SECRET="$(openssl rand -hex 32)" \
  -e NEXT_PUBLIC_APP_URL="http://localhost:3700" \
  tidemeter/tidemeter:latest
```

When the [health check](http://localhost:3700/api/health) shows `"status":"ok"`, you're ready to create an account. To restart later with the same credentials, run `docker start tidemeter-db`, then `docker start tidemeter`.

### Add your first website

1. Open [localhost:3700/admin](http://localhost:3700/admin) to create the first admin account. You don't need an email server.
2. Go to the [dashboard](http://localhost:3700) and select **Add Website**. Enter a hostname such as `localhost` for a local test or `example.com` for a live site.
3. Select your site in the sidebar, open **Website Settings → Tracking Code**, and copy the script into the `<head>` of your website.

The tracking code includes your site's public Website ID and your server address. For a live website, [deploy TideMeter over HTTPS](#deployment) so visitors' browsers can reach it.

```html
<script
  defer
  data-website-id="YOUR_WEBSITE_ID"
  src="https://analytics.example.com/t.js"
></script>
```

### Verify tracking

The tracker is about **2.7 KB gzipped**. The updated Docker container serves the new `/t.js` automatically. Keep your standard snippet. If you host a separate copy on a CDN or your own site, replace it with `/t.js` from the upgraded server and purge stale caches. [Check your tracker upgrade](https://tidemeter.com/docs/tracker#upgrading-the-tracker) before using private tests.

Open **Website Settings → Tracking status** and visit a page on the registered domain or a subdomain. **Collection enabled** means the site accepts requests. **Last saved pageview** confirms that a pageview reached the database. The panel checks every ten seconds for about two minutes while waiting for the first pageview. Use **Refresh** to check again.

The panel shows the latest event marked by `t.js`, compares the latest stored hostname with the site's domain, and counts custom events and excluded property fields over the last 24 hours. TideMeter keeps only a count of the fields it drops. After an upgrade, script detection and exclusion counts depend on new data.

**No pageviews yet?** Check the script address, website ID, Do Not Track, blocking extensions and content security policy. Private and loopback addresses are excluded by default. For local testing, set `EXCLUDE_PRIVATE_IPS=false` and restart the app. A `202` from `POST /api/collect` can mean a queued or excluded event. A domain or website mismatch returns `403` and a processing error returns `500`.

### Try a private test

1. Check for a recent **Tracking script → Detected** after a regular visit. Personal and team owners and global administrators can choose **Start private test** in **Tracking status**.
2. Enter a page on the registered domain or a subdomain, then select **Open test page**. Keep the link private. Try a tracked action and return to Settings to see the last ten results, including masked paths, accepted property names and exclusion reasons.
3. Keep the test in the same tab and origin. The test ID stays in that tab's `sessionStorage` until you close it. If storage is blocked, stay on the first page. Other tabs and origins can record normal traffic. Your site still processes real actions such as purchases.
4. Close the test tab and choose **Stop test** to erase the results. Tests expire after ten minutes. An expired test tab stays isolated from live collection.

The tracker sends test events to `/api/collect/test`. They never create pageviews, sessions, visitor links or goal completions. The test omits property values, URL queries, account IDs, page titles and referrers.

### Track clicks and section views without writing JavaScript

In **Website Settings → Tracking Code**, choose **Click** or **Visibility**, enter an event name and copy the attribute into the element's opening tag.

```html
<section data-tm-view="pricing_view">
  <h2>Pricing</h2>
  <a href="/signup" data-tm-click="signup_click">Start a trial</a>
</section>
```

In **Goals**, compare how often visitors see pricing and click the signup link. By default, each click counts and a section counts once per page as soon as 1% enters the viewport in a visible tab. Keep a separate event for completed signups.

Expand **Advanced options** to customize a view or attach properties to either event. For example, count a pricing view after 75% of the section stays on screen for 500 milliseconds and label clicks by plan.

```html
<section data-tm-view="pricing_view" data-tm-view-percent="75" data-tm-view-ms="500">
  <a href="/signup" data-tm-click="signup_click" data-tm-prop-plan="pro">Try Pro</a>
</section>
```

The timer restarts if visibility drops below the threshold or the visitor switches tabs. Add `plan` to **Allowed event properties** before collecting clicks to compare plans in **Goals**. The browser sends the property to the collector, so keep personal data out of the markup.

To track outbound links, enable the option in **Tracking Code** and replace your site's script. Add `destination_domain` to **Allowed event properties** before collecting clicks to see hostnames in **Goals → outbound_click → Event properties**. The tracker sends only the destination hostname. A named click takes precedence over automatic outbound tracking.

### Custom events

The tracker records pageviews automatically, including route changes in single-page apps that use the History API. To measure completed signups, call `track` after your app confirms the new account. Add `plan` to **Allowed event properties** for this website to include the plan in this example.

```javascript
window.tidemeter?.track("signup", { plan: "pro" });
```

In [**Goals**](https://tidemeter.com/docs/dashboard#goals), choose `signup` to compare conversion rates by channel. Filter by a channel to see how many signups included each `plan` value. You can also use an exact page path such as `/welcome` as a goal if it only appears after signup.

In **Funnels**, add the page paths `/pricing` and `/signup`, then the event `signup`. Overall conversion is the share of visitors who viewed `/pricing` and then completed both remaining steps in order. Only pageviews count toward URL steps.

To investigate drop-off, filter by **Device is mobile**, **Channel is Email** and **Page is /pricing**. Choose [**Save segment**](https://tidemeter.com/docs/dashboard#saved-segments) to reuse these filters on the site. Open a reached or dropped-off count to inspect the matching visits in **User Journeys**. The report keeps the selected dates and counts later steps even if the campaign tag only appeared on the landing page.

To compare two launches, open the [date picker](https://tidemeter.com/docs/dashboard#date-range-picker) in **Traffic** or **Goals**. Enter the first and last UTC dates, choose **Compare with → Custom dates**, enter the other launch dates and select **Apply**. The report URL keeps both periods and your filters. Choose **Previous period** to restore automatic comparison.

In [**Goals → Goal trends**](https://tidemeter.com/docs/dashboard#goal-trends), select a point on either chart to compare it with the corresponding interval in the other period. Each visit appears at its first matching pageview, together with all its completions in that report period. **Completion changes by source** ranks the largest gains and losses. Select a source and open a converting session to see its journey.

In **Traffic** or **Goals**, select **Add note** to mark a release or campaign. Choose a UTC date in the selected range and enter a short description. Website editors can change [chart notes](https://tidemeter.com/docs/dashboard#chart-notes) for the team. Public share links omit them.

<details>
<summary>Tracking script options</summary>

| Attribute | Purpose | Default |
| --- | --- | --- |
| `data-website-id` | Public ID from the site's tracking code | Required |
| `data-host-url` | Base URL for the collection endpoint | Script origin |
| `data-auto-track` | Track pageviews and History API navigation | `true` |
| `data-track-outbound` | Count HTTP(S) link clicks outside the current hostname and the hosts listed in `data-domains` | `false` |
| `data-respect-dnt` | Skip tracking when the browser signals Do Not Track | `true` |
| `data-domains` | Comma-separated list of exact hostnames, matched case-insensitively | All hostnames |

With `data-auto-track="false"`, call `window.tidemeter?.track()` to record a pageview manually. See the [tracking script guide](https://tidemeter.com/docs/tracker) for more examples.

</details>

## Docker Compose

The repository includes a [Compose file](docker/docker-compose.yml) that builds TideMeter from source and starts PostgreSQL. Run these commands on a development machine. Compose publishes the app on port `3700` and PostgreSQL on port `5480`.

```bash
git clone https://github.com/tidemeter/tidemeter.git
cd tidemeter
cp apps/web/.env.example .env
```

Set `PAYLOAD_SECRET` and `SESSION_SALT_SECRET` in the root `.env`. Generate a separate value for each with `openssl rand -hex 32`. Then start the stack and [add your first website](#add-your-first-website).

```bash
docker compose -f docker/docker-compose.yml up -d --wait
```

### Demo mode

Use the demo overlay on a separate PostgreSQL installation. The dashboard is public and read-only. Sign-in, admin access and event collection are disabled.

```bash
docker compose -f docker/docker-compose.yml -f docker/docker-compose.demo.yml up -d
```

Open the [local dashboard](http://localhost:3700) to explore **Demo Website** (`demo.example.com`). It has 1,500 simulated events across 90 days, including locations, campaigns, returning visitors and three funnels. The first visit each day brings the sample dates up to date, even after a long break. Select **Websites → Add Website** to preview setup.

Open **Website Settings** to preview collection privacy, public sharing and history deletion. The demo uses example rules, IP addresses and a sample sharing link. All controls are read-only.

### ClickHouse mode

To store analytics in ClickHouse, start the stack with the ClickHouse overlay. PostgreSQL still stores accounts, teams, and site settings. Switching storage engines doesn't move existing events.

```bash
docker compose -f docker/docker-compose.yml -f docker/docker-compose.ch.yml up -d
```

## Deployment

Start with one CPU core and 1 GB of RAM. The [deployment guide](https://tidemeter.com/docs/deployment) covers hosting options and HTTPS with Nginx or Caddy.

- Pin the image to a [release tag](https://hub.docker.com/r/tidemeter/tidemeter/tags) that supports your architecture. The `latest` tag follows releases. Builds from `main` use the short commit SHA.
- Use `NODE_ENV=production`. Set `NEXT_PUBLIC_APP_URL` to your public HTTPS address. Store `PAYLOAD_SECRET` and `SESSION_SALT_SECRET` securely and reuse them across upgrades.
- Replace development database credentials, keep database ports private, and schedule backups.
- Create the first admin before opening access to the public. Put the app behind an HTTPS reverse proxy that overwrites `X-Forwarded-For` and `X-Real-IP`.
- Check [database migrations](#database-migrations) before upgrading an older installation.

## Configuration

See [`apps/web/.env.example`](apps/web/.env.example) for examples. Local development reads `apps/web/.env`. Docker Compose reads the root `.env` for substitutions and passes only the settings listed under `environment` in the Compose files.

| Variable | What it controls | Default |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection for users, teams, websites and temporary session state | Required |
| `PAYLOAD_SECRET` | Authentication secret, at least 32 random characters | Required in production |
| `SESSION_SALT_SECRET` | Independent secret used to derive the daily visitor salt. In production, `/api/health` returns `503` if this is missing or blank. | Required in production |
| `NEXT_PUBLIC_APP_URL` | Public address of your TideMeter instance | `http://localhost:3700` in Compose |
| `ANALYTICS_DB_TYPE` | Event storage engine, `postgresql` or `clickhouse` | `postgresql` |
| `ANALYTICS_DATABASE_URL` | Optional separate PostgreSQL database for events | `DATABASE_URL` |
| `DEMO_MODE` | Open a public, read-only dashboard with rolling sample data | `false` |
| `TRUSTED_PROXY_HOPS` | Number of trusted proxy hops for client IP lookup | `1` |
| `EXCLUDED_QUERY_PARAMS` | Extra comma-separated query names, case-insensitive. Use `*` to remove every parameter, including UTM tags | Common credentials, session keys and email |
| `URL_MASKS` | Extra comma-separated path templates such as `/orders/:id,/teams/:team/projects/:id`. Each placeholder masks one segment, including on deeper paths. Invalid templates fail the startup health check | `/users/:id,/accounts/:id` |
| `ALLOWED_EVENT_PROPERTIES` | Default case-sensitive property keys for sites without their own allowlist | None |
| `EXCLUDE_PRIVATE_IPS` | Ignore private, loopback, link-local and carrier-grade NAT addresses | `true` |
| `EXCLUDED_IPS` | Additional IPv4 and IPv6 addresses or CIDRs, comma-separated. Invalid entries make `/api/health` return `503` at startup. | None |
| `ANALYTICS_RETENTION_DAYS` | Permanently remove analytics older than this many full UTC days across all sites on startup and every 24 hours | Disabled |
| `COLLECT_RATE_LIMIT_PER_MINUTE` | Event collection rate per IP per app instance | `120` |

Restart the app after editing environment variables. Changes in Website Settings need no restart. If no client IP reaches TideMeter, the loopback fallback is excluded. Make sure your trusted proxy replaces incoming forwarding headers.

<details>
<summary>ClickHouse connection settings</summary>

| Variable | Purpose | Default |
| --- | --- | --- |
| `CLICKHOUSE_URL` | HTTP endpoint | `http://localhost:8123` |
| `CLICKHOUSE_DATABASE` | Analytics database | `tidemeter_analytics` |
| `CLICKHOUSE_USER` | Database user | `default` |
| `CLICKHOUSE_PASSWORD` | Database password | Empty |

</details>

<details>
<summary>GeoIP location lookup</summary>

TideMeter can look up country, region, and city using a local MaxMind database. Without one, location fields stay empty and tracking continues.

For Docker, mount a persistent volume at `/app/apps/web/data`. The repository's Compose file already does this. Provide MaxMind credentials or a direct download URL. At startup, the container downloads the file if it's missing, due for a refresh, or you force a download.

| Variable | Purpose | Default |
| --- | --- | --- |
| `MAXMIND_ACCOUNT_ID` and `MAXMIND_LICENSE_KEY` | Credentials for MaxMind downloads | Unset |
| `GEO_DATABASE_URL` | Direct link to a `.mmdb` file or `.tar.gz` archive | Unset |
| `GEOIP_EDITION_ID` | MaxMind edition, including the paid `GeoIP2-City` option | `GeoLite2-City` |
| `GEOIP_DB_PATH` | Local database file | `/app/apps/web/data/${GEOIP_EDITION_ID}.mmdb` in Docker |
| `GEOIP_UPDATE_INTERVAL_DAYS` | File age in days before a refresh | `7` |
| `FORCE_GEO_DOWNLOAD` | Set to `1` to force a download on startup | Unset |

For local development, export your download credentials or URL, then run the downloader.

```bash
cd apps/web
pnpm geoip:download
```

Set `GEOIP_DB_PATH=./data/GeoLite2-City.mmdb` in `apps/web/.env` before starting the app.

</details>

<details>
<summary>Admin accounts and email delivery</summary>

An existing admin can create users at `/admin`. You can change your password at `/admin/account`. Without an email provider, Payload logs account emails and TideMeter keeps reports disabled.

For password resets and optional reports, set `RESEND_API_KEY` to use Resend or configure `SMTP_HOST` for SMTP. Resend takes precedence when both are set. Set `SMTP_FROM_ADDRESS` to a sender your provider accepts and restart the app.

Open **Website Settings → Reports** to subscribe your account email. Both options start off. Weekly reports compare traffic, sources and the site's primary goal with the previous week on Mondays at 08:00 UTC. Goal notifications group matches for up to five events or exact page paths into one email about every five minutes. To unsubscribe, uncheck the weekly report, remove all goals and save.

| Variable | Purpose | Default |
| --- | --- | --- |
| `RESEND_API_KEY` | Resend HTTP API key | Unset |
| `SMTP_HOST` and `SMTP_PORT` | SMTP server and port | No host, port `587` |
| `SMTP_USER` and `SMTP_PASSWORD` | SMTP credentials | Unset |
| `SMTP_SECURE` | Use implicit TLS | `true` on port 465, otherwise `false` |
| `SMTP_TLS_SERVERNAME` | Certificate hostname when connecting via internal DNS | SMTP host |
| `SMTP_FROM_ADDRESS` | Sender address for either provider | `no-reply@localhost` |
| `SMTP_FROM_NAME` | Sender name for either provider | `TideMeter` |

</details>

## Database migrations

TideMeter runs migrations at runtime, on the first request that initializes Payload CMS. The Docker health check calls `/api/health` to trigger this step. You can use the same endpoint for Kubernetes startup and readiness probes.

1. In production, Payload applies pending [versioned migrations](apps/web/src/migrations/) and records them in `payload_migrations`. Development uses schema push by default. Set `PAYLOAD_DB_PUSH=false` to test migrations in development.
2. TideMeter applies [session](packages/analytics/drizzle/0002_active_sessions.coordinator.sql) and [private test](packages/analytics/drizzle/0004_tracking_tests.coordinator.sql) migrations to the application database and the [PostgreSQL](packages/analytics/drizzle/) or [ClickHouse](packages/analytics/clickhouse/) event migrations to the analytics database. A PostgreSQL advisory lock coordinates replicas.
3. If you enabled [demo mode](#demo-mode), TideMeter seeds the sample data.

The first check can take longer while the database initializes. If initialization fails, `/api/health` returns `503`. Check the logs for `[payload:onInit]` errors and verify that the database role can create schema objects and owns the tables it needs to alter.

When upgrading from fixed half-hour sessions, update all collectors. Visits spanning the rollout can split. All replicas need the same application database and `SESSION_SALT_SECRET`. Existing session IDs and blank hostnames are left unchanged. Session assignment works with older scripts. [Script detection and private tests](#verify-tracking) require the updated tracker.

### Recover missing historical sessions (PostgreSQL)

Use this one-time recovery only if you're missing PostgreSQL session history from v0.1.22 or earlier. [Version 0.1.23](https://github.com/tidemeter/tidemeter/releases/tag/tidemeter-v0.1.23) and later record new sessions automatically. Skip this step on fresh installations or if you already restored your history.

ClickHouse calculates sessions from stored events and needs no backfill. Events that v0.1.22 never stored in ClickHouse cannot be recovered.

Upgrade all app instances first. If today’s visits need recovery, wait until after midnight UTC. Choose a quiet period on large installations because recovery scans historical events.

Choose one recovery method. From the Docker host, replace `tidemeter` with your app container name or ID.

```sh
docker exec tidemeter backfill-sessions
```

Inside the updated app container, run `backfill-sessions` directly. On a standalone server, load the app environment and run the bundled script from the deployment directory.

```sh
node packages/analytics/scripts/backfill-sessions.mjs
```

The commands use `ANALYTICS_DATABASE_URL` or fall back to `DATABASE_URL`. They take no credentials on the command line and report the number of sessions restored. No repository checkout is required.

With direct PostgreSQL access, you can also run [backfill-sessions.sql](packages/analytics/scripts/backfill-sessions.sql) in a SQL editor connected to the analytics database. Recovery skips complete sessions and the current UTC day. No recurring job is needed.

### Upgrading an old deployment created in push mode

Older deployments may already have the initial schema but no entries in `payload_migrations`. The migration runner would try to recreate existing tables.

**Back up the database first.** Run this SQL only if the migration history is empty and you've verified that the schema matches the [initial migration](apps/web/src/migrations/20260405_190832.ts).

```sql
INSERT INTO payload_migrations (name, batch, created_at, updated_at)
VALUES ('20260405_190832', 1, NOW(), NOW());
```

Restart the app to apply later migrations. Leave pending migrations unmarked. Reconcile any development `batch = -1` marker before unattended startup. Setting `PAYLOAD_DB_PUSH=true` cannot establish a baseline or enable schema push in production.

## Development setup

Use [Node.js](https://nodejs.org) 26.15.1 or later in the 26.x line, [pnpm](https://pnpm.io) 12.30.1, and PostgreSQL 16 or later. Skip the nvm step if you already have the [pinned Node.js version](.nvmrc).

```bash
git clone https://github.com/tidemeter/tidemeter.git
cd tidemeter
nvm install && nvm use
npm install -g pnpm@12.30.1
pnpm install --frozen-lockfile
cp apps/web/.env.example apps/web/.env
```

The example points to PostgreSQL on port `5480`. To start just that database, run the following command.

```bash
docker compose -f docker/docker-compose.yml up -d postgres
```

If you use your own database, update both `DATABASE_URL` and `ANALYTICS_DATABASE_URL` in `apps/web/.env`. Set both secrets, then run `pnpm dev` and open [localhost:3700/admin](http://localhost:3700/admin).

| Command | Purpose |
| --- | --- |
| `pnpm build` | Build all packages and the production app |
| `pnpm test` | Run the Vitest suites |
| `pnpm lint` | Run the workspace linters |

### Prepare a schema change for production

After changing a Payload collection, generate a migration in development.

```bash
cd apps/web
pnpm exec payload migrate:create
```

Include the migration, JSON snapshot, regenerated `index.ts`, and `payload-types.ts` in your change. For PostgreSQL analytics, update the [Drizzle schema](packages/analytics/src/schema/tables.ts) and add a numbered SQL file in [`packages/analytics/drizzle/`](packages/analytics/drizzle/).

Test a Payload upgrade against fresh and existing PostgreSQL databases from the repository root.

```bash
docker build -f docker/Dockerfile -t tidemeter:payload-migration-validation .
pnpm test:migrations
```

## Architecture

TideMeter is a TypeScript monorepo managed with pnpm and Turborepo. The Next.js 16.5 app uses Payload CMS 3 for accounts and site settings. The dashboard uses Tailwind CSS 4 and Recharts.

```text
Website with t.js
       |
       v
Next.js app (dashboard, admin, REST API)
       |
       +-- Payload CMS ---------> PostgreSQL (users, teams, websites, subscriptions)
       |
       +-- Optional reports ----> Resend or SMTP
       |
       +-- /api/collect/test ---> Application PostgreSQL (temporary test results)
       |
       +-- /api/collect --------> Event buffer
                                       |
                                       v
                               Assign session IDs <--> Application PostgreSQL
                                       |
                                       v
                               PostgreSQL or ClickHouse
```

The app writes events in batches of 100 or every five seconds. Replicas share temporary session state and private tests in the application database, even with ClickHouse. At startup and every 30 minutes, TideMeter removes expired tests and session state with no activity for over an hour. This leaves time for delayed batches. PostgreSQL writes events and updates session totals in one transaction. ClickHouse calculates sessions from stored events when you open a report.

### Project structure

| Path | Contents |
| --- | --- |
| [`apps/web/`](apps/web/) | Dashboard, admin panel, API routes, and event processing |
| [`packages/analytics/`](packages/analytics/) | Drizzle schema, migrations, and adapters for PostgreSQL and ClickHouse |
| [`packages/tracker/`](packages/tracker/) | Dependency-free tracking script bundled as `t.js` with Rollup |
| [`packages/ui/`](packages/ui/) | Shared React components |
| [`packages/tsconfig/`](packages/tsconfig/) | Shared TypeScript configuration |
| [`docker/`](docker/) | Production Dockerfile and Compose files |
| [`scripts/`](scripts/) | Demo data and migration tests |

## Contributing

Found a bug or have an idea? [Open an issue](https://github.com/tidemeter/tidemeter/issues) or read the [contributing guide](https://tidemeter.com/docs/contributing). For setup problems, include your TideMeter version, database type, and steps to reproduce the issue. Remove credentials and visitor data from logs before sharing them.

## License

[MIT](LICENSE) © 2026 TideMeter
