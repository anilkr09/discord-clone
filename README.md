# DiscordClone

[![CI](https://github.com/anilkr09/discord-clone/actions/workflows/ci.yml/badge.svg)](https://github.com/anilkr09/discord-clone/actions/workflows/ci.yml)
[![CodeQL](https://github.com/anilkr09/discord-clone/actions/workflows/codeql.yml/badge.svg)](https://github.com/anilkr09/discord-clone/actions/workflows/codeql.yml)

## 1. Project Overview

**DiscordClone** is a full-stack, real-time chat platform inspired by Discord, built with **Spring Boot 3.5**, **React + TypeScript**, **STOMP over WebSockets**, **PostgreSQL (Flyway)**, **Redis**, and an optional **Kafka** transactional outbox pipeline.

It is engineered for correctness, security, and horizontal scaling: centralized HTTP & STOMP authorization, DTO-only API boundaries enforced by ArchUnit, rotating HttpOnly refresh cookies with reuse revocation, atomic Redis Lua presence, multi-replica fan-out behind nginx, and Testcontainers + Playwright E2E CI.

---

## 2. Features

- **Authentication & Sessions**
  - Registration and case-insensitive login with Bean Validation and unique lower-case DB indexes (`V7`).
  - Short-lived in-memory access JWTs (`15m`) paired with rotating `HttpOnly` refresh cookies (`7d`, `SameSite=Strict`, `X-CSRF-Protection` header).
  - Reuse detection: replaying a replaced refresh token revokes the entire login and closes its WebSockets across all replicas.
  - Cross-tab refresh serialization (`navigator.locks`) and sign-out sync; Redis token-bucket rate limiting on auth, invite joins, and chat sends.
- **Servers, Channels & Invites**
  - Create, update, leave, and delete servers (cascading deletes preserve DMs).
  - Create, rename, and delete channels with server-scoped authorization and live member-only broadcasts.
  - Privacy-safe server member list (`ServerMemberDTO`, omits emails/credentials) with live online/offline grouping and role labels.
  - Reusable and `fresh=true` invite links with atomic single-use claims and an `/invite/:code` landing page (preserving `?next=` through login).
- **Real-Time Messaging & Direct Messages**
  - Channel chat and `channel_members`-backed DMs (independent of any server; server-derived recipients with block checks).
  - Optimistic sends with client `nonce`, delivery failure timeouts, inline edit (`Enter` / `Escape`), delete confirmation, and live `(edited)` / delete updates.
  - Cursor-based message pagination (`before` / `limit`) with `"Load older messages"` scroll-back.
- **Friends & Presence**
  - Send, accept, reject, remove, and block flows with real-time updates over `/user/queue/friends`.
  - Friend-scoped live presence (`ONLINE`, `IDLE`, `DND`, `OFFLINE`) with multi-tab / reload grace period and custom status persistence.
- **Security & Operations**
  - Centralized `PermissionService` (`@PreAuthorize`) and declarative `StompSecurityConfig` (`denyAll` default).
  - RFC 7807 `ProblemDetail` errors and structured `/user/queue/errors` STOMP frames; Actuator `/livez`/`/readyz`, Prometheus metrics, ECS JSON logs, and opt-in OpenTelemetry tracing.

---

## 3. Screenshots

<img width="1464" height="855" alt="DiscordClone chat view" src="https://github.com/user-attachments/assets/05fe74fe-ee37-45e4-88c2-01f301e01575" />

<img width="1415" height="860" alt="DiscordClone friends and presence" src="https://github.com/user-attachments/assets/ece67323-61f6-4b86-be31-9d4b886c2692" />

<img width="1415" height="860" alt="DiscordClone server channels" src="https://github.com/user-attachments/assets/0517a2bb-e8e9-4b72-bb57-62869506c76f" />

---

## 4. Architecture

```mermaid
flowchart LR
  SPA["React + Vite SPA"] -->|HTTP + STOMP /ws| LB["nginx LB (:8080)"]
  LB --> B1["Backend Replica 1"]
  LB --> B2["Backend Replica 2"]
  B1 & B2 --> PG[("PostgreSQL 16\n(Flyway V1–V8)")]
  B1 & B2 <-->|Presence, Sessions,\nRate Limits, ClusterBus| RD[("Redis 7")]
  B1 & B2 -.->|kafka profile:\nOutboxRelay| KF[("Apache Kafka\n(KRaft)")]
  KF -.->|MessageFanOut| B1 & B2
  KF -.-> C["consumer (:8081)"]
  C -.-> PG
```

- **Stateless HTTP + WebSockets:** nginx round-robins HTTP requests and upgrades `/ws` connections without sticky sessions.
- **Cross-replica delivery (`ClusterBus`):** pushes (edits, deletes, channel events, presence) and sign-out socket closures publish to Redis pub/sub channel `cluster:events`, reaching every replica's in-memory STOMP broker.
- **Shared contract (`contract`):** `MessageCreatedV1` record compiled into both the root application and `consumer`.

---

## 5. Message Flow

`MessageService` always delegates to a profile-selected `MessageEventPublisher`. Both profiles save the message inside the database transaction via `DatabaseMessagePersistenceService` before any client sees it.

```mermaid
flowchart TB
  Send["STOMP /app/chat.send"] --> Auth["PermissionService + RateLimiter"]
  Auth --> Save["DB Transaction: save Message"]
  Save -->|local profile| After["AFTER_COMMIT ChatBroadcast"]
  After --> Bus["Redis ClusterBus (cluster:events)"]
  Bus --> WS1["All Replicas → STOMP /topic or /user/queue"]

  Save -->|kafka profile| Outbox["Same Tx: INSERT INTO outbox"]
  Outbox --> Relay["OutboxRelay\n(pg_try_advisory_xact_lock)"]
  Relay --> Topic["Kafka: message-events"]
  Topic --> FanOut["MessageFanOut\n(group fanout-{instance-id})"]
  FanOut --> WS2["Each Replica → Local Sockets"]
  Topic --> Worker["consumer (:8081)\nON CONFLICT DO NOTHING"]
  Worker -->|after retries| DLT["Kafka: message-events-dlt"]
```

| Aspect | `local` profile (default) | `kafka` profile |
|---|---|---|
| **Persistence** | `DatabaseMessagePersistenceService` | `DatabaseMessagePersistenceService` + `outbox` row in the same transaction |
| **Publishing** | `AFTER_COMMIT` `ChatBroadcast` → Redis `ClusterBus` | `OutboxRelay` (single active instance via advisory lock, ordered batches of 100, retries every `1s`) |
| **Fan-out** | Redis pub/sub `cluster:events` | Per-instance `MessageFanOut` consumer group (`fanout-${app.instance-id}`) |
| **Broker outage** | N/A | Messages persist in `messages` + `outbox` and drain automatically when Kafka recovers |
| **Standalone worker** | Not used | `consumer` (`:8081`) provides idempotent replay/backfill and dead-lettering (`message-events-dlt`) |

---

## 6. Presence Architecture

Presence is **derived, never stored as stale truth**, and avoids Redis keyspace notifications completely.

### Redis Data Structures

| Key | Type | Purpose |
|---|---|---|
| `presence:{userId}` | Hash | `hb` (last heartbeat), `act` (last activity), `custom`, `until`, `status`, `loaded` |
| `presence:alive` | Sorted Set | Users with active heartbeats, scored by epoch ms |
| `presence:sessions:{userId}` | Sorted Set | Open socket session IDs, scored by deadline (`now + heartbeatTtl`) |
| `presence:leaving` | Sorted Set | Users in the clean-disconnect grace period |
| `friends:{userId}` | Set | Cached accepted friend usernames (`10m` TTL, invalidated `AFTER_COMMIT`) |

### Atomic Transitions & Defaults (`app.presence.*`)

- **Lua scripts (`PresenceStore`):** `DISCONNECT` (starts grace period only when the last socket closes), `SWEEP` (run every `1s` by `PresenceSweeper` to detect silent or grace-expired departures), and `ANNOUNCE` (emits only when status actually changes — prevents duplicate `OFFLINE`).
- **Resolution order (`PresenceState.resolve`):** liveness (`heartbeatTtl = 30s`) → unexpired custom status (`customTtl = 24h`, rehydrated from Postgres after Redis loss) → recent activity (`onlineWindow = 30s`, `activityThrottle = 5s`).
- **Clean disconnect grace:** `disconnectGrace = 8s` — closing one tab or reloading within 8 seconds produces no `OFFLINE` flicker.
- **Scoped delivery:** `PRESENCE_CHANGED` is sent only to accepted friends and the user on `/user/queue/presence`. Clients drive heartbeats every `10s` from a Web Worker (`ticker.worker.ts`) to avoid background-tab throttling.

---

## 7. Technology Stack

| Layer | Technologies |
|---|---|
| **Backend** | Java 17, Spring Boot 3.5, Spring Security, Spring WebSocket (STOMP), Spring Data JPA, Spring Kafka, Flyway (`V1`–`V8`), jjwt 0.12, Micrometer, OpenTelemetry, springdoc OpenAPI 3.1 |
| **Data & Messaging** | PostgreSQL 16, Redis 7, Apache Kafka (KRaft) |
| **Frontend** | React, TypeScript (strict), Vite, MUI, TanStack Query, `openapi-fetch`, `openapi-typescript`, `@stomp/stompjs`, Vitest, Playwright |
| **Infrastructure & CI** | Docker (multi-stage, non-root images including `nginx-unprivileged`), Docker Compose, nginx, GitHub Actions, Testcontainers, ArchUnit, CodeQL, gitleaks, Trivy, Dependabot |

---

## 8. Getting Started

### Prerequisites
- Docker & Docker Compose
- Java 17+ *(only if running `./gradlew :bootRun` directly on your host)*
- Node 22+ *(only if running the Vite dev server on your host)*

### 1. Configure `.env`

```bash
cp .env.example .env
# Edit .env (plain KEY=value lines, no quotes, no "export"):
#   JWT_SECRET=<at least 64 chars, e.g. openssl rand -hex 64>
#   DB_PASSWORD=<password>
#   REDIS_PASSWORD=<password>
#   PGADMIN_PASSWORD=<password>
#   LOG_FORMAT=   # leave empty for plain-text logs locally (unset = ECS JSON)
```

### 2. Local development (`local` profile)

```bash
docker compose up -d db redis
./gradlew :bootRun                         # Backend on http://localhost:8080
cd frontend && npm install && npm run dev  # Frontend on http://localhost:5173
```

### 3. Multi-replica Docker stack (`--profile app`)

Builds and runs **2 backend replicas** behind nginx (`:8080`) and the non-root frontend image (`:3000`):

```bash
docker compose --profile app up -d --build
```

### 4. Kafka outbox & consumer (`--profile kafka`)

```bash
# Host backend with Kafka + consumer containers
docker compose --profile kafka up -d
SPRING_PROFILES_ACTIVE=kafka ./gradlew :bootRun

# Or run the full multi-replica stack in Kafka mode
APP_PROFILE=kafka docker compose --profile app --profile kafka up -d --build
```

---

## 9. Configuration

### Environment Variables

| Variable | Purpose | Default |
|---|---|---|
| `JWT_SECRET` | HS512 signing key (≥64 chars) | **Required** |
| `DB_PASSWORD` | PostgreSQL password for `dev_user` | **Required** |
| `REDIS_PASSWORD` | Redis auth password | **Required** (compose) |
| `PGADMIN_PASSWORD` | pgAdmin default password | **Required** (compose) |
| `FRONTEND_URL` | Origin used when building invite links | `http://localhost:5173` |
| `ALLOWED_ORIGINS` | Comma-separated CORS & WebSocket origin allowlist | `http://localhost:*` |
| `COOKIE_SAME_SITE` | Refresh cookie `SameSite` attribute | `Strict` |
| `COOKIE_SECURE` | Refresh cookie `Secure` flag | `true` |
| `APP_PROFILE` | Spring profile for Docker `backend` replicas | `local` |
| `BACKEND_REPLICAS` | Replica count under `--profile app` | `2` |
| `FRONTEND_PORT` | Host port for `--profile app` frontend | `3000` |
| `MANAGEMENT_PORT` | Actuator / Prometheus port | `9091` |
| `LOG_FORMAT` | `ecs` for JSON logs, empty string for plain text | `ecs` |
| `TRACING_EXPORT` | Enable OTLP trace export (`true`/`false`) | `false` |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | OpenTelemetry collector HTTP endpoint | *(empty)* |
| `SEED_PASSWORD` | Dev seed password (requires `app.seed.enabled=true`) | *(empty)* |
| `VITE_API_BASE_URL` | API origin without `/api` (frontend build/dev) | `http://localhost:8080` |

### Profiles

- **Spring profiles:** `local` (default, `ClusterBus` fan-out) · `kafka` (transactional outbox + `OutboxRelay` + `MessageFanOut`).
- **Docker Compose profiles:** default (`db`, `redis`, `pgadmin`, `kafka`, `kafka-init`, `kafka-ui`) · `app` (`backend` ×2, `lb`, `frontend`) · `kafka` (`consumer` on `:8081`).

---

## 10. API and WebSocket Interfaces

### REST Resource Groups

| Resource | Endpoints | Notes |
|---|---|---|
| **Auth** | `POST /api/auth/{register,login,refresh}`, `DELETE /api/auth/refresh` | Refresh & logout use HttpOnly cookie + `X-CSRF-Protection: 1` |
| **Servers** | `GET/POST /api/servers`, `GET/PUT/DELETE /api/servers/{serverId}` | Owner-gated updates/deletes; cascading delete preserves DMs |
| **Members & Roles** | `GET /api/servers/{serverId}/members`, `POST/DELETE /api/servers/{serverId}/members/{userId}`, `PUT /api/servers/{serverId}/members/{userId}/role` | Member list omits emails/credentials |
| **Channels** | `GET/POST /api/channels/{serverId}`, `GET/PUT/DELETE /api/channels/{serverId}/{channelId}` | Server-scoped membership & admin guards |
| **Direct Messages** | `POST /api/dms/{userId}` | Returns server-less DM channel backed by `channel_members` |
| **Messages** | `GET /api/messages/channels/{channelId}?before=&limit=`, `PUT/DELETE /api/messages/{messageId}` | Cursor pagination; author-only edit/delete |
| **Friends** | `GET /api/friends`, `POST /api/friends/request`, `GET /api/friends/requests{/outgoing}`, `PUT /api/friends/{accept,reject}/{requestId}`, `DELETE /api/friends/{friendId}`, `POST/DELETE /api/friends/block/{targetId}` | Real-time notifications on `/user/queue/friends` |
| **Invites** | `POST /api/invites/create?serverId=&fresh=`, `POST /api/invites/join/{code}` | Atomic claim; frontend route `/invite/:code` |
| **Users & Status** | `GET /api/users`, `GET /api/users/{id}`, `GET /api/users/username/{username}`, `GET /api/users/search`, `GET /api/users/{me,friends,{userId}}/status`, `POST/DELETE /api/users/status/custom` | Presence reads scoped to self, friends, or shared server |
| **Operations** | `GET /livez`, `GET /readyz`, `GET :9091/actuator/prometheus`, `GET :8081/actuator/health/readiness` | Consumer health & metrics on `:8081` |

### STOMP over WebSocket (`/ws`)

Every server push uses a versioned envelope: `WsEvent { type, version: 1, payload }`.

| Direction | Destination | Purpose |
|---|---|---|
| **Client → Server** | `/app/chat.send` | Send message (`content`, `channelId`, `nonce`) |
| **Client → Server** | `/app/heartbeat` | Presence heartbeat (every `10s`) |
| **Client → Server** | `/app/activity` | User activity signal (throttled) |
| **Server → Client** | `/topic/channels/{channelId}/messages` | `MESSAGE_CREATED`, `MESSAGE_UPDATED`, `MESSAGE_DELETED` |
| **Server → Client** | `/topic/servers/{serverId}/channels` | `CHANNEL_CREATED`, `CHANNEL_UPDATED`, `CHANNEL_DELETED` |
| **Server → Client** | `/user/queue/messages` | Incoming/echoed direct messages |
| **Server → Client** | `/user/queue/friends` | `FRIEND_REQUEST_RECEIVED`, `FRIEND_ACCEPTED`, `FRIEND_REJECTED`, `FRIEND_REMOVED` |
| **Server → Client** | `/user/queue/presence` | `PRESENCE_CHANGED` (friends + self only) |
| **Server → Client** | `/user/queue/errors` | `ERROR` frames (`status`, `message`) |

---

## 11. Testing and CI

### Commands

```bash
# Backend: compile, PMD, unit + Testcontainers integration tests, ArchUnit, JaCoCo (needs Docker)
./gradlew build

# Frontend: OpenAPI typegen, strict tsc --noEmit, Vite build, ESLint, Vitest
cd frontend && npm run build && npm run lint && npm test

# Two-browser Playwright E2E (requires backend on :8080)
cd frontend && npm run test:e2e
```

### GitHub Actions Automation

- **`CI` (`.github/workflows/ci.yml`):**
  - `backend` — `./gradlew build` (incl. `AuthorizationMatrixTest`, `StompSecurityTest`, `ControllerBoundaryTest`, `OpenApiContractTest`, `DataModelTest`, `LegacyMigrationTest`, `SessionTest`, `SocketLifetimeTest`, `RateLimitTest`, `RealtimeTest`, `KafkaPipelineTest`, `KafkaOutageTest`, `ClusterTest`).
  - `frontend` — `npm ci`, `npm run lint`, `npm test`, `npm run build`.
  - `secrets` — `gitleaks` scan against the working tree.
  - `e2e` — boots Postgres, Redis, `:bootJar`, and runs Playwright Chromium two-user flow.
  - `dependency-review` — blocks PRs introducing high-severity vulnerable dependencies.
  - `images` — builds `backend`, `consumer`, and `frontend` images and scans with Trivy (`CRITICAL`, fixable).
- **`CodeQL` (`.github/workflows/codeql.yml`):** static security analysis for `java-kotlin` and `javascript-typescript` on PRs, pushes to `main`, and weekly schedule.

---

## 12. Project Structure

```text
.
├── build.gradle / settings.gradle   # Multi-module Gradle root (app, contract, consumer)
├── Dockerfile                       # Multi-stage layered non-root backend image
├── docker-compose.yml               # Local infra, --profile app (2x backend + lb + frontend), --profile kafka
├── contract/                        # Shared MessageCreatedV1 Kafka event schema
├── consumer/                        # Standalone JDBC Kafka consumer (retries, DLT, :8081 probes/metrics)
├── ops/
│   ├── nginx/lb.conf                # WebSocket-aware nginx load balancer
│   └── prometheus/alerts.yml        # Consumer lag, downtime, and DLT alert rules
├── config/pmd/                      # PMD ruleset
├── src/main/java/com/discordclone/
│   ├── cluster/                     # Redis pub/sub ClusterBus
│   ├── config/                      # Security, WebSocket, Async, OpenAPI, Metrics, MDC, Scheduling
│   ├── controller/                  # REST & STOMP controllers
│   ├── dto/ / payload/              # Strict DTO request/response boundary
│   ├── exception/                   # ApiException hierarchy, ProblemDetail, STOMP error handler
│   ├── kafka/                       # OutboxMessageEventPublisher, OutboxRelay, MessageFanOut, health
│   ├── model/ / repository/         # JPA entities & Spring Data repositories
│   ├── presence/                    # PresenceStore (Lua), sweeper, notifier, FriendDirectory
│   ├── security/                    # PermissionService, StompSecurityConfig, JwtService, LoginSessions, RateLimiter
│   ├── service/                     # Domain services & after-commit ChatBroadcaster
│   └── websocket/                   # WsDestinations, WsEvent envelope, lifecycle listener
├── src/main/resources/db/migration/ # Flyway migrations V1–V8
└── frontend/
    ├── Dockerfile / nginx.conf      # Multi-stage build + non-root nginx-unprivileged (:8080)
    ├── openapi.json                 # Committed OpenAPI 3.1.0 contract
    ├── e2e/                         # Two-browser Playwright tests
    └── src/
        ├── api/                     # openapi-fetch client, generated schema.d.ts, session manager
        ├── components/              # Auth, chat, friends, layout, servers, user UI
        ├── features/messages/       # React Query message cache, optimistic sends, scroll-back
        ├── hooks/                   # useServers, useServerMembers, useChannels, useFriends, useStatus
        ├── providers/               # AuthProvider
        ├── realtime/                # Singleton STOMP client, SubscriptionManager, events, ticker.worker
        └── services/ / types/       # Typed API wrappers and domain types
```

---

## 13. License

No license file is included in this repository. All rights reserved.
