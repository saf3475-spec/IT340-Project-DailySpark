# IT340-Project-DailySpark
DailySpark is a full-stack web application deployed in a local IaaS environment of VM's.

It gives people a single place to find fresh, interesting content each day without searching several sites.
Every day the site automatically publishes a set of curated sections, and registered members can discuss each one in a comment thread. 
Members can also suggest questions for the community, which turns a passive reading site into a conversation.

# Architecture

| VM | Role | Host-only IP | Adapters |
|---|---|---|---|
| fe01 | Nginx serving the React build, proxying `/api` to the back end | 192.168.56.10 | NAT + host-only |
| be01 | Node/Express API, bcrypt hashing, forwards logs (M3) | 192.168.56.11 | NAT + host-only |
| db01 | PostgreSQL | 192.168.56.12 | Host-only (NAT only for updates) |
| log01 | Log storage (M3) | 192.168.56.13 | Host-only (NAT only for updates) |

Request path: browser → Nginx (fe01) → `/api` → Express (be01) → PostgreSQL (db01). The back end is the only VM that talks to the database.

# Firewall (UFW: default deny inbound and outbound, logging on)

Every rule below names the sender, the destination and the port.

| VM | Direction | Port | From (sender) | To (destination) | Purpose |
|---|---|---|---|---|---|
| fe01 | in | 80/tcp (IPv4 + IPv6) | Anywhere | fe01 | Website traffic to Nginx |
| fe01 | out | 3000/tcp | 192.168.56.10 | 192.168.56.11 | Nginx passes `/api` requests to the back end |
| fe01 | out | 67/udp (IPv4 + IPv6) | Anywhere | Anywhere | DHCP for the NAT adapter |
| be01 | in | 3000/tcp | 192.168.56.10 | be01 | Only the front end can reach the API |
| be01 | out | 5432/tcp | 192.168.56.11 | 192.168.56.12 | The API talks to PostgreSQL |
| be01 | out | 67/udp (IPv4 + IPv6) | Anywhere | Anywhere | DHCP for the NAT adapter |
| be01 | out | 53/udp and 53/tcp | be01 NAT address (10.0.2.15) | 10.0.2.3 | DNS through the VirtualBox resolver, on enp0s3 |
| be01 | out | 443/tcp | be01 NAT address | one rule per API IP (table below) | Fetch daily content, restricted by IP |
| be01 | out | 123/udp | be01 NAT address | any | Time sync (NTP). Time servers rotate, so no single IP can be pinned |
| db01 | in | 5432/tcp | 192.168.56.11 | db01 | Only the back end can reach the database |
| db01 | out | none | none | none | NAT is switched on only for updates |
| log01 | in/out | none | none | none | Not configured yet |

## External API allow-list (be01)

IPs resolved on 2026-12-05 at 03:36 UTC. If an API stops working, re-check its IP first.

| API | Host | IP(s) |
|---|---|---|
| ZenQuotes | zenquotes.io | 164.90.138.201 |
| Wikimedia (image, On This Day) | api.wikimedia.org | 208.80.154.224 |
| Useless Facts | uselessfacts.jsph.pl | 167.235.107.212 |
| Dictionary API | api.dictionaryapi.dev | 104.21.3.60, 172.67.153.59 |

Known issue: be01 uses chrony, which defaults to encrypted NTS (4460/tcp, blocked). The plain-NTP rule is in place; switching chrony to plain NTP is planned with the MFA work.

## Planned firewall rules (Milestone 3)

These rules are planned but not yet active. Each one names the sender, the destination and the port.

| VM | Direction | Rule | Purpose |
|---|---|---|---|
| fe01 | in | 443/tcp from anywhere | HTTPS for the site (optional, earns more credit) |
| be01 | out | 443/tcp to each API's IP, on the NAT adapter (enp0s3) | Fetch daily content from Wikimedia, ZenQuotes, uselessfacts and dictionaryapi. Each IP is listed on its own, never "allow all". |
| be01 | out | 53 to the NAT resolver 10.0.2.3 | DNS, so the API hostnames can be looked up |
| be01 | out | 123/udp | Time sync (NTP) |
| be01 | out | 22/tcp to 192.168.56.13 | Send logs to log01 |
| log01 | in | 22/tcp from 192.168.56.11 | Receive logs from be01 only |
| all | in/out | Temporary allow, then delete | `git`, `apt` and `npm` updates (53, 443, and 80 if needed) |

The API IP addresses will be recorded with the date they were resolved, because they can change.

# Database setup (db01)
- PostgreSQL listens on localhost and 192.168.56.12 (`listen_addresses`).
- `pg_hba.conf` allows only user `dsapp` to database `dailyspark` from 192.168.56.11/32 using scram-sha-256.
- `dsapp` has SELECT and INSERT only on the `users` table; passwords are stored as bcrypt hashes.

# Back end (be01)
- Endpoints: `GET /api/health`, `POST /api/register`, `POST /api/login`.
- Parameterized queries prevent SQL injection; input is validated; requests are accepted only from 192.168.56.10.
- Credentials are kept in `.env` (not in Git). Events are written to `backend/logs/app.log`.

# Front end (fe01)
- React (Vite) app in `client/`, built with `npm run build` and served from `/var/www/dailyspark`.
- Nginx config: `deploy/dailyspark.nginx.conf`.

# Logs (Milestone 2)
System logs in `/var/log` (`auth.log`, `syslog`, `ufw.log`, Nginx and PostgreSQL logs) plus the application log above.

# Git workflow
Work happens on the `dev` branch; `main` holds the final version. Only fe01 and be01 push or pull; db01 and log01 are documented here.

# AI usage
AI assistance is documented in the project's Trello board.