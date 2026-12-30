# TideMeter

**Self-hosted web analytics without cookies**

TideMeter is an open-source alternative to Google Analytics for developers and small teams. See which campaigns bring visitors to your site, follow their path through your pages, and measure how many complete a signup or purchase.

[Try the live demo](https://demo.tidemeter.com) · [Documentation](https://tidemeter.com/docs) · [GitHub](https://github.com/tidemeter/tidemeter) · [Image tags](https://hub.docker.com/r/tidemeter/tidemeter/tags)

[![TideMeter dashboard showing visitor trends, top pages, referrers, and countries](https://raw.githubusercontent.com/tidemeter/tidemeter/main/tidemeter-dashboard-screenshot.png)](https://demo.tidemeter.com)

The image includes the dashboard, tracking script, and REST API. PostgreSQL stores accounts, site settings, and analytics by default. You can use ClickHouse for analytics while keeping accounts and settings in PostgreSQL.

## Quick start with Docker Compose

This local setup uses PostgreSQL 16 and the prebuilt TideMeter image. Docker selects the Linux AMD64 or ARM64 image automatically. You need Docker Compose and OpenSSL. No Git checkout or Node.js installation is required.

### 1. Generate your secrets

In an empty directory, run the following in Bash or Zsh. Keep the resulting `.env` file private and reuse it across upgrades.

```bash
(
  umask 077
  set -C
  for key in POSTGRES_PASSWORD PAYLOAD_SECRET SESSION_SALT_SECRET
  do
    printf '%s=%s\n' "$key" "$(openssl rand -hex 32)"
  done > .env
)
```

### 2. Save this as `compose.yaml` in the same directory

```yaml
services:
  tidemeter:
    image: tidemeter/tidemeter:latest
    ports:
      - "127.0.0.1:3700:3000"
    environment:
      DATABASE_URL: postgresql://tidemeter:${POSTGRES_PASSWORD:?Missing POSTGRES_PASSWORD}@postgres:5432/tidemeter
      PAYLOAD_SECRET: ${PAYLOAD_SECRET:?Missing PAYLOAD_SECRET}
      SESSION_SALT_SECRET: ${SESSION_SALT_SECRET:?Missing SESSION_SALT_SECRET}
      NEXT_PUBLIC_APP_URL: http://localhost:3700
    depends_on:
      postgres:
        condition: service_healthy
    restart: unless-stopped

  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: tidemeter
      POSTGRES_USER: tidemeter
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?Missing POSTGRES_PASSWORD}
    volumes:
      - pg-data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD", "pg_isready", "-h", "127.0.0.1", "-U", "tidemeter"]
      interval: 5s
      timeout: 5s
      retries: 10
    restart: unless-stopped

volumes:
  pg-data:
```

### 3. Start TideMeter

```bash
docker compose up -d --wait
```

The image runs database migrations automatically. Once the [health check](http://localhost:3700/api/health) reports `ok`, open [localhost:3700/admin](http://localhost:3700/admin) to create the first admin account. You don't need an email server.

If startup fails, check `docker compose logs tidemeter postgres`. The `pg-data` volume holds your database. Running `docker compose down -v` deletes it.

## Use an existing PostgreSQL database

If you already have PostgreSQL 16 or later, you can run just the TideMeter container. Create a private `tidemeter.env` file with these four settings.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string reachable from the container, such as `postgresql://user:password@db.example.com:5432/tidemeter` |
| `PAYLOAD_SECRET` | Authentication secret generated with `openssl rand -hex 32` |
| `SESSION_SALT_SECRET` | A second, independently generated secret for visitor IDs |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3700` for local use or your public HTTPS URL |

Use one `NAME=value` per line. The database user needs permission to create and alter TideMeter's tables.

```bash
docker run -d --name tidemeter \
  --env-file tidemeter.env \
  -p 127.0.0.1:3700:3000 \
  --restart unless-stopped \
  tidemeter/tidemeter:latest
```

## Track your first pageview

1. After creating your admin account, open the [dashboard](http://localhost:3700) and select **Add Website**.
2. Enter the site's hostname, such as `localhost` for a local test or `example.com` for a live site.
3. Copy the script from **Settings → Tracking Code** into your site's `<head>`.
4. Visit the site and refresh the dashboard after a few seconds. A successful `POST /api/collect` returns `202`.

The tracker respects Do Not Track by default. It records pageviews automatically, including navigation in single-page apps. See the [tracking guide](https://tidemeter.com/docs/tracker) to add custom events and measure conversions.

Private and loopback addresses are excluded by default. Set `EXCLUDE_PRIVATE_IPS=false` for local tests. Use **Website Settings → General → Collection privacy** to configure [privacy rules](https://tidemeter.com/docs/configuration#collection-privacy) per site.

## Production and upgrades

Both examples bind the app to localhost. For a live site, create the first admin before opening public access, configure an HTTPS reverse proxy, and set `NEXT_PUBLIC_APP_URL` to the public address. Keep PostgreSQL private and back up the database and secrets.

- `latest` follows published releases.
- To pin a deployment, copy the version number or full release tag from [Docker Hub tags](https://hub.docker.com/r/tidemeter/tidemeter/tags).
- Short commit SHA tags are builds from the `main` branch.

Read the [release notes](https://github.com/tidemeter/tidemeter/releases) and [migration guide](https://github.com/tidemeter/tidemeter#database-migrations) before upgrading. If you pinned a version, update the image tag in `compose.yaml` first.

```bash
docker compose pull tidemeter
docker compose up -d --wait
```

For optional email delivery, configure Resend (`RESEND_API_KEY`) or SMTP and set `SMTP_FROM_ADDRESS`. In the Compose example above, add those variables under `services.tidemeter.environment` in `compose.yaml`. For `docker run`, add them to `tidemeter.env`. Recreate the app container to apply changes.

Users can then opt in to weekly reports and goal notifications in **Website Settings → Reports**. Without a provider, reports stay disabled.

For ClickHouse, GeoIP and email settings, see the [configuration reference](https://tidemeter.com/docs/configuration). The [deployment guide](https://tidemeter.com/docs/deployment) includes reverse proxy examples.

## Support and license

[Report an issue](https://github.com/tidemeter/tidemeter/issues) with your image tag, database type, and steps to reproduce the problem. Remove credentials and visitor data from logs before sharing them.

TideMeter is available under the [MIT license](https://github.com/tidemeter/tidemeter/blob/main/LICENSE).
