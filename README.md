# IT340-Project-DailySpark

DailySpark is a full-stack web application deployed in a local IaaS environment of VMs (VirtualBox, four Ubuntu Server 24.04 LTS machines).

It gives people a single place to find fresh, interesting content each day without searching several sites.
Every day the site automatically publishes a set of curated sections (quote, image, fun fact, word of the day, "on this day" and a community question), and registered members can discuss each one in a comment thread.
Members can also suggest questions for the community, which turns a passive reading site into a conversation.

Stack: PostgreSQL, Express/Node, React (built with Vite), Nginx.

# Architecture

| VM | Role | Host-only IP | Adapters |
|---|---|---|---|
| fe01 | Nginx serving the React build, proxying `/api` to the back end | 192.168.56.10 | NAT + host-only |
| be01 | Node/Express API (bcrypt, sessions, MFA), daily content job, log relay | 192.168.56.11 | NAT + host-only |
| db01 | PostgreSQL | 192.168.56.12 | Host-only (NAT only for updates) |
| log01 | Central log storage (rsyslog receiver) | 192.168.56.13 | Host-only (NAT only for updates) |

Request path: browser → Nginx (fe01) → `/api` → Express (be01) → PostgreSQL (db01). The back end is the only VM that talks to the database.

Log path: fe01 and db01 → be01 → log01 (see "Logging").

## VirtualBox network configuration

- Host-only network: `192.168.56.0/24`, host at `192.168.56.1`, **DHCP server disabled**. All VMs use static addresses.
- fe01 and be01 have two adapters: NAT (internet, DHCP) and host-only (static). db01 and log01 are host-only; their NAT adapter is only connected briefly for updates.
- The host reaches the site at `http://localhost:8080` through a VirtualBox NAT port forward (`127.0.0.1:8080` → fe01:80).
- Netplan: the host-only interface has a static address, no gateway and `dhcp4: false`; the NAT interface stays on DHCP. The default route must be via `10.0.2.2` on the NAT interface (checked with `ip route`).
- No pfSense and no DMZ: the back end filters traffic and every VM has its own firewall.

Screenshots: ![Host-only network](docs/virtualbox-host-only-network.png)
![Adapters per VM](docs/virtualbox-fe01-adapters.png)
![Adapters per VM](docs/virtualbox-be01-adapters.png)
![Adapters per VM](docs/virtualbox-db01-adapters.png)
![Adapters per VM](docs/virtualbox-log01-adapters.png)
![fe01 port forward](docs/virtualbox-port-forward.png)
![IP and routes](docs/fe01-ip-and-routes.png)
![IP and routes](docs/be01-ip-and-routes.png)
![IP and routes](docs/db01-ip-and-routes.png)
![IP and routes](docs/log01-ip-and-routes.png)

# Firewall (UFW: default deny inbound and outbound, logging on)

Every rule below names the sender, the destination and the port. Replies to allowed connections are permitted by UFW's connection tracking.

| VM | Direction | Port | From (sender) | To (destination) | Purpose |
|---|---|---|---|---|---|
| fe01 | in | 80/tcp (IPv4 + IPv6) | Anywhere | fe01 | Website traffic to Nginx |
| fe01 | out | 3000/tcp | 192.168.56.10 | 192.168.56.11 | Nginx passes `/api` requests to the back end |
| fe01 | out | 514/tcp | 192.168.56.10 | 192.168.56.11 | Ship logs to be01 |
| fe01 | out | 67/udp (IPv4 + IPv6) | Anywhere | Anywhere | DHCP for the NAT adapter |
| be01 | in | 3000/tcp | 192.168.56.10 | be01 | Only the front end can reach the API |
| be01 | in | 514/tcp | 192.168.56.10 | be01 | Receive logs from fe01 |
| be01 | in | 514/tcp | 192.168.56.12 | be01 | Receive logs from db01 |
| be01 | out | 5432/tcp | 192.168.56.11 | 192.168.56.12 | The API talks to PostgreSQL |
| be01 | out | 514/tcp | 192.168.56.11 | 192.168.56.13 | Forward logs to log01 |
| be01 | out | 53/udp and 53/tcp | be01 NAT address (10.0.2.15) | 10.0.2.3 | DNS through the VirtualBox resolver, on enp0s3 |
| be01 | out | 443/tcp | be01 NAT address | one rule per API IP (table below) | Fetch daily content, restricted by IP |
| be01 | out | 123/udp | be01 NAT address | any | Time sync (NTP). Time servers rotate, so no single IP can be pinned |
| be01 | out | 67/udp (IPv4 + IPv6) | Anywhere | Anywhere | DHCP for the NAT adapter |
| db01 | in | 5432/tcp | 192.168.56.11 | db01 | Only the back end can reach the database |
| db01 | out | 514/tcp | 192.168.56.12 | 192.168.56.11 | Ship logs to be01 |
| log01 | in | 514/tcp | 192.168.56.11 | log01 | Receive logs from be01 only |
| log01 | out | none | none | none | log01 never initiates traffic |

## External API allow-list (be01)

IPs resolved on 2026-12-05 at 03:36 UTC. If an API stops working, re-check its IP first (`getent ahostsv4 <host>`).

| API | Host | IP(s) |
|---|---|---|
| ZenQuotes | zenquotes.io | 164.90.138.201 |
| Wikimedia (image, On This Day) | api.wikimedia.org | 208.80.154.224 |
| Useless Facts | uselessfacts.jsph.pl | 167.235.107.212 |
| Dictionary API | api.dictionaryapi.dev | 104.21.3.60, 172.67.153.59 |

Time sync: be01 runs chrony. Ubuntu's default chrony config uses encrypted NTS (needs 4460/tcp, which is blocked), so it was switched to plain NTP (`pool ntp.ubuntu.com iburst maxsources 4`), which uses the 123/udp rule above. Plain NTP is not encrypted, which is acceptable here. Correct time is required for MFA codes.

## Temporary rules for updates

fe01 and be01 need the internet briefly for `git pull` and `npm install`. `scripts/temp-net.sh` opens DNS (to 10.0.2.3, port 53) and HTTPS (443) on the NAT adapter, runs a command (default `git pull origin dev`), and then removes **only the rules it added** (a rule that already existed, such as be01's permanent DNS rule, is left alone). The rules are removed even if the command fails. Open and close times are written to `~/temp-net.log`. db01 and log01 do not use git; their NAT adapter is connected only while they are updated.

# Database setup (db01)

- PostgreSQL listens on localhost and 192.168.56.12 (`listen_addresses`).
- `pg_hba.conf` allows only user `dsapp` to database `dailyspark` from 192.168.56.11/32 using scram-sha-256.

| Table | Purpose | Key constraints |
|---|---|---|
| `users` | Accounts | unique username and email; `password_hash` (bcrypt); `mfa_secret` (encrypted) and `mfa_enabled` |
| `content` | One row per content type per day | `UNIQUE (content_date, type)`; `type` limited to quote, image, fact, word, history, question |
| `comments` | Discussion under each content row | foreign keys to `content` and `users`; index on (content_id, created_at) |
| `questions` | Community question queue | foreign key to `users`; `used_on` is empty until the question is used |

Permissions for the application user `dsapp` (least privilege, no DELETE anywhere):

- `users`: SELECT, INSERT, and UPDATE only on `mfa_secret` and `mfa_enabled`
- `content`, `comments`: SELECT, INSERT
- `questions`: SELECT, INSERT, and UPDATE only on `used_on`
- USAGE on the sequences of the tables above

Passwords are stored only as bcrypt hashes (cost 12). TOTP secrets are stored encrypted (AES-256-GCM, key in `.env`).

# Back end (be01)

Express API in `backend/`, run by systemd (`deploy/dailyspark-api.service`: runs as the normal user, restarts on failure, starts at boot).

| Endpoint | Access | Purpose |
|---|---|---|
| `GET /api/health` | public | Health check |
| `POST /api/register` | public | Create an account, then start MFA setup |
| `POST /api/login` | public | Step 1: check the password |
| `POST /api/mfa/setup` | pending login (setup) | Create the TOTP secret and QR code |
| `POST /api/mfa/confirm` | pending login (setup) | Prove the authenticator works, turn MFA on, log in |
| `POST /api/mfa/verify` | pending login (verify) | Step 2 of every later login: check the 6-digit code |
| `GET /api/me` | logged in | Who am I (used on page load) |
| `POST /api/logout` | public | Clear the login cookies |
| `GET /api/content/today` | public | The newest day's content cards |
| `GET /api/content/search` | public | Search and filter: `q`, `type`, `from`, `to`, `sort`, `limit`, `offset` |
| `GET /api/content/:id/comments` | public | Comments on a card |
| `POST /api/content/:id/comments` | logged in | Add a comment (1 to 1000 characters) |
| `POST /api/questions` | logged in | Suggest a question (10 to 200 characters, 5 per day) |
| `GET /api/questions/mine` | logged in | A user's own questions and their status |

Security measures:

- Parameterized queries everywhere; input validated; requests accepted only from 192.168.56.10.
- Passwords hashed with bcrypt cost 12; a dummy hash is compared for unknown usernames so response time does not reveal valid usernames; login failures return one generic message.
- Sessions: a signed JWT (HS256, 1 hour) in an `httpOnly`, `SameSite=Strict` cookie. The secret is only in `.env`.
- MFA (TOTP, enforced for every account): a correct password only gives a 5-minute "pending" cookie that carries a purpose (`setup` or `verify`). The normal login check rejects any token that carries a purpose, so a pending token cannot be used as a login. The real cookie is issued only after a correct 6-digit code. Five wrong codes lock that user's MFA for 5 minutes (counter kept in memory).
- Search sorting uses a fixed allow-list (ORDER BY cannot take placeholders); search text is escaped so `%` and `_` match literally.
- The front end shows user text as plain text, so comments or questions containing HTML are displayed, never run.
- Secrets (`DB_*`, `JWT_SECRET`, `MFA_ENC_KEY`) are in `.env` and never in Git. Passwords, full hashes, TOTP secrets and comment or question text are never logged.

Packages: `express`, `bcrypt`, `pg`, `dotenv`, `jsonwebtoken`, `cookie-parser`, `otplib`, `qrcode`. No other dependencies were added.

# Daily content

`backend/fetch-daily.js` stores one item per type per day:

| Card | Source | Notes |
|---|---|---|
| Quote | ZenQuotes | If it repeats the previous stored quote, `/api/random` is used; if ZenQuotes fails, a local list (`backend/quotes.json`) is used (`QUOTE_FALLBACK` in the log) |
| Image | Wikimedia featured image | Image loads in the browser straight from Wikimedia |
| Fun fact | Useless Facts | Random fact |
| Word of the day | Free Dictionary API | The word is chosen from `backend/words.json` by date; the API supplies the definition |
| On this day | Wikimedia | One event chosen by date |
| Question of the day | Community | The oldest unused question from the `questions` table |

- "Today" means today in New York (`America/New_York`), so content changes at New York midnight.
- Re-running is safe: existing rows are kept (`UNIQUE (content_date, type)`), only missing ones are added. One failed API does not stop the others.
- Schedule: `deploy/dailyspark-fetch.timer` runs the job daily at 00:05 New York time, 3 minutes after every boot, and catches up if the VM was off (`Persistent=true`). A failed run exits with a non-zero code and shows in `journalctl -u dailyspark-fetch`.
- A submitted question is also placed on today's card immediately if today has content but no question yet; otherwise it waits for a day without one.
- Run by hand: `cd backend && node fetch-daily.js`

# Front end (fe01)

- React (Vite) app in `client/`, built with `npm run build` and served from `/var/www/dailyspark`. Packages: `react`, `react-router-dom`, `vite`.
- Pages: Home (daily cards with comment threads), Search, Login, Register, MFA setup, MFA verify, Suggest a question.
- The logged-in state comes from the server (`/api/me`), not from the browser.
- Nginx config: `deploy/dailyspark.nginx.conf`.

# Logging

All VMs send a system log and a custom log to be01; be01 stores them, adds its own, and forwards everything to log01. Shipping is automatic: rsyslog runs as a service, forwards each new line as it is written, remembers its position in each file, and keeps a queue and retries if the next hop is down.

| VM | System log | Custom log |
|---|---|---|
| fe01 | syslog (logins, sudo, UFW, kernel) | Nginx access and error logs |
| be01 | its own syslog | `backend/logs/app.log` (API and daily job events) |
| db01 | syslog | PostgreSQL server log |

- Transport: rsyslog over TCP port 514, VM → be01 → log01, on the host-only network, using IP addresses (no DNS).
- Storage on be01 (for fe01 and db01) and on log01 (for all): `/var/log/remote/<VM name>/<program>.log`. Program names are sanitized so a sender cannot write outside that folder.
- Configs: `deploy/rsyslog/` (be01 relay, fe01 sender, db01 sender, log01 receiver). db01 and log01 do not use git, so their files are kept there for documentation.
- be01: rsyslog runs under AppArmor, which only allows `/var/log`. A local rule (`/etc/apparmor.d/local/usr.sbin.rsyslogd`) allows read access to `backend/logs/` and `app.log` only.
- Limitation: logs travel as plain text. This is acceptable on the private host-only network; TLS would be a future improvement.

Custom log format (`app.log`): `<ISO timestamp (UTC)> <EVENT> <JSON details>`

Events: `SERVER_START`, `REJECTED_SOURCE`, `REGISTER_OK`, `REGISTER_DUPLICATE`, `PASSWORD_HASHED`, `LOGIN_PASSWORD_OK`, `LOGIN_OK`, `LOGIN_FAIL`, `LOGOUT`, `AUTH_FAIL`, `MFA_SETUP_STARTED`, `MFA_ENABLED`, `MFA_FAIL`, `MFA_LOCKED`, `COMMENT_ADDED`, `QUESTION_SUBMITTED`, `QUESTION_PROMOTED`, `FETCH_START`, `FETCH_OK`, `FETCH_SKIPPED`, `FETCH_FAIL`, `FETCH_RETRY`, `FETCH_DONE`, `QUOTE_REPEAT`, `QUOTE_FALLBACK`, plus `*_ERROR` events.

## Proof that passwords are hashed

On registration the log records a description of the hash, never the password or the full hash:

```
2026-12-05T... PASSWORD_HASHED {"username":"...","hash_algo":"bcrypt","cost":12,"hash_prefix":"$2b$12$","hash_length":60}
```

The database agrees:

```
sudo -u postgres psql -d dailyspark -c "SELECT username, left(password_hash,7) AS prefix, length(password_hash) AS len FROM users;"
```

The same line is visible on log01: `sudo grep PASSWORD_HASHED /var/log/remote/be01/dailyspark-app.log`.

# Operations

- Deploy front end (fe01): `bash scripts/temp-net.sh`, then `cd client && npm run build`, `sudo cp -r dist/* /var/www/dailyspark/`, `sudo chown -R www-data:www-data /var/www/dailyspark`, `sudo nginx -t`, `sudo systemctl reload nginx`.
- Deploy back end (be01): `bash scripts/temp-net.sh`, then `sudo systemctl restart dailyspark-api`.
- All of fe01, be01 and db01 must be running; log01 only needs to be running for log shipping.

# Git workflow

Work happens on the `dev` branch; `main` holds the final version and is merged when a part is final. Only fe01 and be01 push or pull (HTTPS with a personal access token, never stored in Git); large changes are written in VS Code on the host, pushed to GitHub and pulled on the VMs. db01 and log01 are documented here.

# Known limitations and future work

- HTTPS is not enabled (the login cookie's `Secure` flag is off); with HTTPS it would be turned on.
- Logs are shipped in plain text (TLS would fix this).
- A JWT cannot be revoked before it expires (1 hour); logout deletes the cookie in the browser.
- The MFA lockout counter is in memory and resets when the API restarts.
- Questions are used oldest-first with no admin approval.
- A failed daily run is not retried automatically (it is repeated at the next boot, or can be run by hand).
- API IP addresses in the firewall can change and then need updating.

# Credits

- Quotes provided by [ZenQuotes.io](https://zenquotes.io/).
- Images and "on this day" from Wikimedia, facts from Useless Facts, definitions from the Free Dictionary API.

# AI usage

AI assistance (Claude) was used for design discussions, code and documentation drafts. Each use is recorded on the relevant card of the project's Trello board, and all code was reviewed, deployed and tested by me.
