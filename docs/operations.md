# Operations

How zendiloWatch runs, is reached, saved and restored. Architecture:
[architecture.md](architecture.md).

## Starting

```bash
cp .env.example .env    # ZENDILOWATCH_PUBLIC_URL at least
mkdir -p data           # owned by PUID:PGID from .env (default 1000:1000)
docker compose up -d --build
docker compose logs zendilowatch | grep setup_code
```

With the image CI publishes, `compose.ghcr.yaml` takes the place of
`compose.yaml`: copied to the server as `compose.yaml`, beside `.env`, it
pulls `ghcr.io/mavnezz/zendilowatch` (`ZENDILOWATCH_IMAGE` pins a version), which is
public: no `docker login` is needed. `docker compose pull && docker compose
up -d` updates it.

Open `ZENDILOWATCH_PUBLIC_URL/setup`, enter the setup code from the log and create the
first administrator. The code is only written while there is no account; set
`ZENDILOWATCH_SETUP_CODE` for automated setups.

`GET /health/live` answers as long as the process runs; `GET /health/ready`
answers 503 with its reasons when the database does not answer, free disk is
below `ZENDILOWATCH_MIN_FREE_DISK` or a writer stalled. The image's `HEALTHCHECK`
asks `/health/live`.

## Reached directly

Compose publishes port 8080 (`ZENDILOWATCH_PORT`) on all the host's addresses;
`ZENDILOWATCH_BIND=127.0.0.1` limits it to a proxy on the same host.

Reached without a proxy, over plain HTTP, `ZENDILOWATCH_PUBLIC_URL` is that
`http://` address (`http://docker-host:8080`). With `https://` or none,
zendiloWatch sets secure cookies, which browsers keep over HTTPS only (and from
`localhost`): the setup and sign-in then answer `insecure_connection`
instead of a session the browser would drop.

## Behind the reverse proxy

zendiloWatch speaks plain HTTP on one port; the proxy terminates TLS. It needs:

- the original `Host` (or `X-Forwarded-Host`), for the check that requests that
  change something come from zendiloWatch's own pages;
- `X-Forwarded-For`, believed from `ZENDILOWATCH_TRUSTED_PROXIES` only;
- no buffering for `/api/v1/logs/stream` (Server-Sent Events). zendiloWatch sends
  `X-Accel-Buffering: no`, which Nginx honours; Caddy and Traefik stream by
  default.
- request bodies up to `ZENDILOWATCH_INGEST_MAX_BODY` (1 MiB by default) on
  `/api/*/envelope/` and `/api/v1/ingest/logs`.

Nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_http_version 1.1;
    proxy_read_timeout 1h;
    client_max_body_size 2m;
}
```

Caddy:

```caddyfile
zendilowatch.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

## E-mail

zendiloWatch sends e-mail about new issues and issues that come back after being
resolved, to the addresses in each project's settings. It needs an SMTP server
in `ZENDILOWATCH_SMTP_URL`:

```bash
ZENDILOWATCH_SMTP_URL=smtp://zendilowatch%40example.com:app-password@mail.example.com:587
ZENDILOWATCH_MAIL_FROM=zendiloWatch <zendilowatch@example.com>
```

`smtp://` upgrades with STARTTLS when the server offers it (`?tls=required`
insists); `smtps://` speaks TLS from the start (port 465). Characters such as
`@` in the user or password are percent-encoded. Without the variable zendiloWatch
logs at the start that it sends no e-mail.

The project's settings have *Send a test e-mail*. A failure there shows what
the mail server answered; failures while notifying are logged as warnings and
not retried.

## Data directory

```text
data/
├── zendilowatch.db              accounts, projects, keys, issues, counts, segment catalog
└── segments/
    ├── logs/2026-11-18.db     one file per day of receipt
    ├── logs/2026-11-18.3d.db  the same day of stages that keep their logs 3 days
    ├── events/…
    └── traces/…
```

A day's segment is written to until the day is over; within the next hour it is
closed (its index merged) and never changes again. Retention deletes whole
segment files (`ZENDILOWATCH_RETENTION_*_DAYS`); above `ZENDILOWATCH_MAX_STORAGE` the oldest
days go first.

A stage can keep its logs, errors or traces for days of its own (a project's
*Settings*, *Retention per stage*): its data goes into files of their own,
`<day>.<days>d.db`, deleted when those days are over. A changed setting applies
to data received from then on, within half a minute; what came before stays as
long as it was going to.

The *Storage* page shows what each day, kind, project and stage takes (each
stage's share measured every hour), the free disk, and where the data is heading
at the rate of the last full days: what it settles at, and in how many days the
storage limit or the disk's reserve (`ZENDILOWATCH_MIN_FREE_DISK`) would be reached.

## Backup

zendiloWatch has no backup of its own; the host's backup saves the data directory.
SQLite runs in WAL mode, so copying a database while it is written is not safe.
Two ways that are:

**Stopped, everything.** Simple and complete; ingest is refused while it is
down, and the SDKs drop what they would have sent.

```bash
docker compose stop zendilowatch
tar -C /srv/zendilowatch -czf /backup/zendilowatch-$(date +%F).tar.gz data
docker compose start zendilowatch
```

**Running.** The closed segments do not change any more and are copied as
files; the main database and today's open segments are copied with SQLite's
backup, which is consistent while they are written (needs `sqlite3` on the
host, 3.27 or newer for `VACUUM INTO`):

```bash
set -euo pipefail
src=/srv/zendilowatch/data
dst=/backup/zendilowatch/$(date +%F)
mkdir -p "$dst/segments"
sqlite3 "$src/zendilowatch.db" "VACUUM INTO '$dst/zendilowatch.db'"
today=$(date -u +%F)
for kind in logs events traces; do
  [ -d "$src/segments/$kind" ] || continue
  mkdir -p "$dst/segments/$kind"
  for file in "$src/segments/$kind"/*.db; do
    name=$(basename "$file")
    case "$name" in
      # Today's, also those of stages' own retention (2026-11-20.3d.db).
      "$today".*) sqlite3 "$file" "VACUUM INTO '$dst/segments/$kind/$name'" ;;
      *) cp -p "$file" "$dst/segments/$kind/$name" ;;
    esac
  done
done
```

Closed segments can also be synchronised incrementally (`rsync`), as they never
change after their day.

## Restore

```bash
docker compose stop zendilowatch
mv /srv/zendilowatch/data /srv/zendilowatch/data.before-restore
mkdir /srv/zendilowatch/data
tar -C /srv/zendilowatch -xzf /backup/zendilowatch-2026-11-18.tar.gz   # or copy a running backup's folder to data/
chown -R 1000:1000 /srv/zendilowatch/data                          # PUID:PGID
docker compose start zendilowatch
```

zendiloWatch refuses to start on a database written by a newer release rather than
guessing at it; restore with the release that wrote the backup, or newer.

## Upgrading

`git pull && docker compose up -d --build`. Migrations run at the start; the
data directory stays as it is.

### From Logdock

zendiloWatch was called Logdock before. An existing installation keeps its
data and settings:

- the server still reads the `LOGDOCK_*` variables where the `ZENDILOWATCH_*`
  ones are not set, and keeps using a data directory's `logdock.db` (the
  backup above then copies `logdock.db`);
- the browser moves its remembered theme, language, scope and filters over;
  everyone signs in once more, as the session cookie has a new name.

To switch a server that runs `compose.ghcr.yaml`, rename the variables in
`.env`, take the new file and replace the old container, whose service was
called `logdock`:

```bash
sed -i 's/^LOGDOCK_/ZENDILOWATCH_/' .env
curl -fsSLo compose.yaml https://raw.githubusercontent.com/mavnezz/zendilowatch/main/compose.ghcr.yaml
docker compose pull && docker compose up -d --remove-orphans
```

The image `ghcr.io/mavnezz/logdock` is no longer updated. Forwarders select
containers by the label `zendilowatch.forward` now and read `ZENDILOWATCH_*`
variables ([forwarders.md](forwarders.md)); rename both where they run.
