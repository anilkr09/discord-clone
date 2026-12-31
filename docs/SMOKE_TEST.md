# DiscordClone — M0–M8 Manual Smoke Test Guide

> **Covers:** Local dev (`local`), 2-replica Docker stack (`--profile app`), and Kafka outbox + consumer (`--profile kafka`).  
> **Baseline:** `m8-scale-operate` (Flyway `V1`–`V8`, Spring Boot `3.5.16`, React Query, `ClusterBus`, nginx LB).  
> **Tag legend:** `[API]` = no UI support; run via `curl`, API tool, or STOMP client.

---

## Quick Setup & Prerequisites

### 1. Environment file (`.env`, required for all modes)

```bash
cp .env.example .env
# Edit .env and set non-empty values (plain KEY=value, no quotes, no "export"):
#   JWT_SECRET=<at least 64 chars, e.g. output of: openssl rand -hex 64>
#   DB_PASSWORD=<password>        # existing pgdata volume keeps its original password
#   REDIS_PASSWORD=<password>
#   PGADMIN_PASSWORD=<password>
# Optional for easier reading while testing:
#   LOG_FORMAT=                   # leave empty for plain-text logs (unset = ecs JSON)
```

### 2. Test accounts & browser sessions

Use **three isolated sessions** (normal window, incognito window, second browser profile):
- **Alice** (`AliceTest` — intentionally mixed-case to verify `B11` and `B45`)
- **Bob** (`BobTest`)
- **Charlie** (`CharlieTest` — stranger account for authorization/privacy checks)

Keep **DevTools → Network** and **Console** open in Alice's and Bob's windows.

### 3. Shell helper (for API checks)

```bash
API=http://localhost:8080
```

*(When testing cookies with `curl`, pass `-c /tmp/alice.cookies -b /tmp/alice.cookies` and clean up `/tmp/*.cookies` when finished.)*

---

## Expected Gaps During Testing (M9 — Not Bugs)

Do **not** treat these as regressions; they are planned M9 product gaps:
- **Invite links (`/invite/{code}`):** opening the link in the browser shows no join page yet (`frontend/src/App.tsx` has no `/invite/:code` route). Join via `POST /api/invites/join/{code}` instead.
- **Server members panel:** renders empty (`frontend/src/components/servers/ServerView.tsx` still has `const serverMembers: any[] = [];`).
- **No UI buttons** for editing/deleting messages, leaving/deleting servers, or renaming/deleting channels (test those via the API checks below).
- **Avatars:** render initials fallback (`avatarUrl` is always `""`).

---

## Suite A — Startup, Health, Flyway & Observability (Local Dev)

Start local mode first:

```bash
docker compose up -d db redis
./gradlew :bootRun                         # Terminal 2 (http://localhost:8080)
cd frontend && npm install && npm run dev  # Terminal 3 (http://localhost:5173)
```

- [ ] **A1 `[API]` — Liveness & readiness probes:**
  ```bash
  curl -i "$API/livez"   # expect 200, {"status":"UP"}
  curl -i "$API/readyz"  # expect 200, {"status":"UP"}
  ```
- [ ] **A2 `[API]` — Prometheus metrics on management port (`9091`):**
  ```bash
  curl -s http://localhost:9091/actuator/prometheus | grep -E "^(stomp_sessions|messages_sent_total|presence_transitions_total)"
  ```
  Expect metric families present (values may be `0` before sending messages).
- [x] **A3 — Flyway migrations `V1`–`V8` applied:**
  ```bash
  docker compose exec db psql -U dev_user -d dev_database -c "SELECT version, description, success FROM flyway_schema_history ORDER BY installed_rank;"
  ```
  Expect rows `1`–`8` with `success = t`. Hibernate started cleanly with `ddl-auto=validate`.
- [x] **A4 — Structured logs & no SQL noise:**
  - Without `LOG_FORMAT=plain`: backend logs emit ECS JSON lines.
  - With `LOG_FORMAT=` (empty): readable plain-text logs at `INFO` level, no Hibernate `show-sql` spam, and MDC `userId` appears on authenticated HTTP/STOMP logs.
- [x] **A5 — Compose loopback binding:**
  ```bash
  docker compose ps
  ```
  Expect all published ports bound to `127.0.0.1` (`5432`, `6379`, etc.), never `0.0.0.0`.

---

## Suite B — Auth, Sessions, Refresh Rotation & Rate Limits

- [x] **B1 — Register Alice, Bob, Charlie:** via `http://localhost:5173/register` using `AliceTest`, `BobTest`, `CharlieTest`. All land in `/channels/@me`.
- [x] **B2 — Case-insensitive duplicate conflict (`409`):** try registering `alicetest` again.
  - Expect HTTP `409` `ProblemDetail` response with a clear conflict message (not `500`).
- [x] **B3 — Case-insensitive login (`B45`):** sign out Alice and log in as `alicetest` with the right password → succeeds.
- [x] **B4 — No credentials in logs or console (`B06`, `S3`):** check backend logs and browser console — no plaintext passwords or JWTs printed.
- [ ] **B5 `[API]` — Refresh cookie flags & body omission (`B16`, `B17`):**
  ```bash
  curl -si -X POST "$API/api/auth/login" \
    -H "Content-Type: application/json" \
    -c /tmp/alice.cookies \
    -d '{"username":"AliceTest","password":"<PASSWORD>"}'
  ```
  - Expect `Set-Cookie: refresh_token=...; HttpOnly; SameSite=Strict; Path=/api/auth/refresh`.
  - Expect JSON body contains **no** `refreshToken` field (only access `token`/`user` metadata).
  - Expect `localStorage` in browser has **no** `accessToken` or `refreshToken` keys.
- [x] **B6 — Reload restores session:** refresh `http://localhost:5173/channels/@me` — stays logged in (DevTools shows `POST /api/auth/refresh` with `X-CSRF-Protection: 1`).
- [ ] **B7 `[API]` — CSRF header required on refresh:**
  ```bash
  curl -i -X POST "$API/api/auth/refresh" -b /tmp/alice.cookies
  ```
  Expect HTTP `403` (missing `X-CSRF-Protection`).
- [ ] **B8 `[API]` — Refresh rotation & reuse revocation:**
  1. Copy the cookie file: `cp /tmp/alice.cookies /tmp/alice_old.cookies`.
  2. Rotate once: `curl -i -X POST "$API/api/auth/refresh" -H "X-CSRF-Protection: 1" -b /tmp/alice.cookies -c /tmp/alice.cookies` → expect `200` and a new cookie.
  3. Replay the **old** cookie: `curl -i -X POST "$API/api/auth/refresh" -H "X-CSRF-Protection: 1" -b /tmp/alice_old.cookies` → expect `401`.
  4. Retry the **new** cookie → expect `401` (entire login revoked on reuse).
- [x] **B9 — Sign-out clears cache & syncs tabs (`B34`):** open Alice in two tabs; sign out from one → redirects to `/login`, React Query cache cleared, second tab signs out too. `DELETE /api/auth/refresh` returns `204` with `Max-Age=0`.
- [ ] **B10 `[API]` — `LOGIN` rate limit (`10` per `1m`):** send 11 rapid wrong-password logins for `AliceTest` (varying case/whitespace) → first 10 return `401`, 11th returns `429`. Logging in as `BobTest` still works.

---

## Suite C — Servers, Channels, Roles & Invites

- [x] **C1 — Create server & channel (Alice):** create a server and a `TEXT` channel in the UI. Navigate to `@me` and back to the server → channel appears **once** (no duplicate `B30`).
- [x] **C2 — Invite create, reuse & `fresh=true`:**
  - Click invite dialog in UI (or call `POST /api/invites/create?serverId=<ID>`).
  - Returned `inviteUrl` starts with `http://localhost:5173/invite/` (frontend origin, **not** backend API).
  - Calling `POST /api/invites/create?serverId=<ID>` again returns the **same** reusable code; adding `&fresh=true` returns a **new** code.
- [ ] **C3 `[API]` — Join server via invite code:** as Bob, call `POST /api/invites/join/<CODE>` with Bob's Bearer token → returns `200` `ServerDTO`. Bob sees the server after refresh/navigation.
- [ ] **C4 `[API]` — Single-use / exhausted invite protection (`B37`):** create an invite with `maxUses=1` and join as Bob → Charlie trying the same code fails with `400`/`409`.
- [ ] **C5 `[API]` — Role update route (`B22`):**
  - As Alice (owner), call `PUT /api/servers/<SERVER_ID>/members/<BOB_ID>/role` with `{"role":"ADMIN"}` → expect `200`.
  - Try `{"role":"OWNER"}` → expect `400`.
- [ ] **C6 `[API]` — Server-scoped channel isolation (`B39`):**
  - Call `GET /api/channels/<OTHER_SERVER_ID>/<ALICE_CHANNEL_ID>` → expect `404`.
  - Try updating a channel with an extra `type` field → `type` stays unchanged.
- [ ] **C7 `[API]` — Cascading server delete preserves DMs (`B23`):**
  - *(Run after Suite E creates a DM between Alice and Bob.)* Create a throwaway server + channel + message, call `DELETE /api/servers/<THROW_SERVER_ID>` as owner → `200`/`204`, server/channel/messages gone, Alice–Bob DMs remain intact.

---

## Suite D — Friends & Scoped Presence

- [x] **D1 — Friend lifecycle:** Alice sends friend request to Bob → Bob accepts without reloading both sides (live `/user/queue/friends` event). Verify reject & remove flows on Charlie too.
- [x] **D2 — Live online status:** Bob loads `/channels/@me` → Alice sees Bob **Online** without reloading.
- [x] **D3 — Activity keeps `ONLINE` (`B26`):** Bob moves mouse / clicks for >30s → stays **Online** (no flickering to Idle).
- [x] **D4 — Multi-tab & reload grace period (`8s`, `B51`):**
  - Open Bob in 2 tabs, close 1 tab → Alice does **not** see Bob go Offline.
  - Refresh Bob's remaining tab within 8s → Alice does **not** see Bob go Offline.
- [x] **D5 — Clean disconnect → `OFFLINE` once (`B14`, `B41`):** close Bob's last tab → within ~10s Alice sees Bob **Offline** (check DevTools WS frames: exactly **one** `PRESENCE_CHANGED` `OFFLINE` frame).
- [x] **D6 — Custom status vs offline precedence (`B25`):** Bob sets custom status `DND` → Alice sees `DND`. Bob closes all tabs → after grace period Alice sees **Offline** (not `DND`). When Bob returns, `DND` is restored from Postgres.
- [ ] **D7 `[API]` — Stranger privacy (`B15`):** Charlie (not Bob's friend and not in a shared server) calls `GET /api/users/<BOB_ID>/status` → expect `403`.

---

## Suite E — Messaging, DMs & Real-Time Resilience

- [x] **E1 — Channel send/receive:** Alice and Bob both open the server channel. Send messages from both sides → instant delivery, no duplicate messages on either screen, no Redux errors.
- [x] **E2 — Server-derived DMs with mixed-case usernames (`B11`, `B12`, `B13`, `B24`):**
  - Alice opens DM with `BobTest` (`/channels/@me/<BOB_ID>`, calls `POST /api/dms/<BOB_ID>`).
  - Verify messages deliver both ways even though usernames contain uppercase letters.
  - Reload the DM page → history loads, header shows `BobTest` (not stuck loading).
- [ ] **E3 `[API]` — Block stops DMs:** Alice blocks Bob (`POST /api/friends/block/<BOB_ID>`), tries sending a DM → rejected with error toast / `/user/queue/errors`. Unblock (`DELETE /api/friends/block/<BOB_ID>`) and confirm messaging works again.
- [x] **E4 — Cursor pagination scroll-back:** with >50 messages in a channel, scroll to top and click **"Load older messages"** → older messages prepend without gaps, duplicates, or jumping scroll position.
- [ ] **E5 `[API]` — Edit & delete via API broadcast live (`B05`, `B21`, `B28`, `B49`):**
  - `PUT /api/messages/<MSG_ID>` (`{"content":"edited"}`) as author → updates live in both browsers.
  - `DELETE /api/messages/<MSG_ID>` as author → disappears live in both browsers.
- [x] **E6 — Offline / failed send feedback (`B32`):** stop the backend (`Ctrl+C`), type a message, press Enter → typed text stays in input and failure/error state appears (not silently swallowed). Restart backend → reconnects cleanly with a fresh token (`B33`).
- [ ] **E7 `[API]` — `ProblemDetail` error model (`B29`, `B45`, `B60`):**
  ```bash
  curl -i "$API/api/does-not-exist"  # expect 404 ProblemDetail (NOT 500)
  curl -i -X POST "$API/api/auth/login" -H "Content-Type: application/json" -d '{}'  # expect 400 with fieldErrors
  ```

---

## Suite F — Security Spot Checks

- [ ] **F1 `[API]` — No password hashes or email leaks (`B01`):** call `GET /api/users` and `GET /api/servers` with Alice's token → no `password` field anywhere in JSON; `MessageResp` author has no `email`.
- [ ] **F2 `[API]` — Removed endpoints stay gone (`B02`, `B46`):**
  ```bash
  curl -i -X POST "$API/api/users" -H "Content-Type: application/json" -d '{}'
  curl -i -X PUT "$API/api/users/1/status"
  ```
  Expect `404` or `405` (never `200`).
- [ ] **F3 `[API]` — Stranger HTTP denials (`B03`, `B04`):** Charlie calls `GET /api/servers/<ALICE_SERVER_ID>`, `GET /api/channels/<ALICE_SERVER_ID>`, `GET /api/messages/channels/<ALICE_CHANNEL_ID>`, and `PUT /api/messages/<ALICE_MSG_ID>` → all return `403`.
- [ ] **F4 `[API]` — Stranger STOMP denials (`S1`, `S2`, `B15`, `B31`):** connecting as Charlie and subscribing to `/topic/channels/<ALICE_CHANNEL_ID>/messages`, `/topic/servers/<ALICE_SERVER_ID>/channels`, `/topic/status`, or `/topic/channels/*/messages` → refused/disconnected. Sending directly to `/topic/...` → refused.
- [ ] **F5 `[API]` — HSTS behind TLS proxy (`S7`):**
  ```bash
  curl -si -H "X-Forwarded-Proto: https" "$API/livez" | grep -i strict-transport-security
  ```
  Expect `Strict-Transport-Security` header present.

---

## Suite G — Multi-Replica Cluster Mode (`--profile app`, M8)

Stop the local backend/frontend first (ports `8080` must be free), then run:

```bash
docker compose --profile app up -d --build
docker compose --profile app ps
```

- [ ] **G1 — All services healthy:** `db`, `redis`, **2 `backend` replicas**, `lb` (nginx `:8080`), and `frontend` (`:3000`) all report `healthy` / `running`.
- [ ] **G2 — Cross-instance real-time (`ClusterBus`):**
  - Open Alice and Bob at `http://localhost:3000` (if cookies fail over plain HTTP, set `COOKIE_SECURE=false` in `.env` and restart `backend`).
  - Send channel messages, DMs, and toggle Bob's presence/offline — all arrive across the load balancer without reload.
- [ ] **G3 — Cross-instance logout:** sign out Alice → active sockets close across replicas (even if connected to the other backend container).
- [ ] **G4 — Replica failover check:** stop one backend container (`docker stop <one-backend-container>`) → `http://localhost:8080/readyz` stays `200 UP` and chat continues on the surviving replica.
- [ ] **G5 — Cleanup:** `docker compose --profile app down`.

---

## Suite H — Kafka Outbox & Consumer Mode (`--profile kafka`, M2, M7)

```bash
docker compose --profile kafka up -d
SPRING_PROFILES_ACTIVE=kafka ./gradlew :bootRun
```

*(Ensure the backend has started at least once so Flyway creates `messages` and `outbox` before sending.)*

- [ ] **H1 `[API]` — Consumer readiness & metrics (`:8081`):**
  ```bash
  curl -s http://localhost:8081/actuator/health/readiness   # expect UP with db & listeners UP
  curl -s http://localhost:8081/actuator/prometheus | grep kafka_consumer_fetch_manager_records_lag_max
  ```
- [ ] **H2 — Normal send via outbox + fan-out:**
  - Send a channel message and a DM → delivered live to Alice and Bob.
  - Check DB: row exists in `messages`, and `outbox` drains back to `0`:
    ```bash
    docker compose exec db psql -U dev_user -d dev_database -c "SELECT count(*) FROM outbox;"
    ```
  - Check consumer logs: no errors; duplicate `ON CONFLICT DO NOTHING` succeeds cleanly.
- [ ] **H3 — Broker outage durability (`B19`, `B56`):**
  1. Stop Kafka: `docker compose stop kafka`.
  2. Send a message from Alice → request returns immediately (does **not** stall STOMP).
  3. Confirm row exists in **both** `messages` and `outbox` (`count(*) >= 1`).
  4. Start Kafka: `docker compose start kafka`.
  5. Wait a few seconds → `OutboxRelay` drains `outbox` back to `0` and delivers the message to `message-events` / `MessageFanOut`.
- [ ] **H4 — Cleanup:** `docker compose --profile kafka down`.

---

## Sign-Off Results

| Suite | Focus | Status | Notes / Bugs Found |
|---|---|---|---|
| A | Startup, health, Flyway, observability | `[ ] Pass  [ ] Fail` | |
| B | Auth, refresh rotation, CSRF, rate limits | `[ ] Pass  [ ] Fail` | |
| C | Servers, channels, roles, invites | `[ ] Pass  [ ] Fail` | |
| D | Friends & scoped presence | `[ ] Pass  [ ] Fail` | |
| E | Messaging, DMs, scroll-back, resilience | `[ ] Pass  [ ] Fail` | |
| F | Security spot checks | `[ ] Pass  [ ] Fail` | |
| G | Multi-replica (`--profile app`) | `[ ] Pass  [ ] Fail` | |
| H | Kafka outbox & consumer (`--profile kafka`) | `[ ] Pass  [ ] Fail` | |

**Temp file cleanup:** `rm -f /tmp/alice.cookies /tmp/alice_old.cookies`
