# DiscordClone — M0–M8 Change Report

> **Scope:** `v0.0.2..m8-scale-operate` (10 commits, 2026-11-25 to 2026-11-26)  
> **Totals:** 481 per-commit file entries (A: 113 · M: 314 · D: 53 · R: 1) across **284 unique files** (+12,607 / −10,000 lines)  
> **Bulk / generated files:** Grouped into summary rows per commit (deleted `node_modules/`, `build/libs/`, `data/`, `.DS_Store`, `frontend/package-lock.json`, `frontend/openapi.json`, `frontend/src/api/schema.d.ts`, and `frontend/eslint-suppressions.json`). Every source, config, migration, CI, Docker, test, and documentation file is listed individually.  
> **Excluded (outside M0–M8):** Rename `EXPLAIN.md` → `SpringWSSecurityEXPLAIN.md` and uncommitted `+145` lines in `docs/IMPLEMENTATION.md`.  
> **Security note:** No historical secrets, tokens, passwords, or keys removed in M0 are reproduced here.

---

## Executive Summary

Between `v0.0.2` (`e0ae84a`) and `m8-scale-operate` (`95a690f`), the repository moved from a non-compiling single-instance prototype with committed secrets and ad-hoc authorization to a multi-module, Flyway-managed, contract-typed, horizontally scalable stack with end-to-end automated tests and CI security scanning.

| Area | Before (`v0.0.2`) | After M8 (`95a690f`) |
|---|---|---|
| **Build & CI** | Backend and 5 test classes failed to compile; broken CI/Docker workflows; stale junk tracked | Green Gradle multi-module build (root, `contract`, `consumer`), PR CI (backend, frontend, Vitest, gitleaks, Playwright E2E, dependency review, Trivy), CodeQL, Dependabot |
| **Secrets & Network** | Hardcoded JWT secret, Sonar token, DB/Redis passwords, WireGuard key; compose ports exposed on `0.0.0.0` | Secrets loaded from environment / `.env`; loopback-bound compose ports; non-root backend/consumer images *(old values remain in git history and need rotation)* |
| **Authorization** | Missing checks on servers, channels, messages, and STOMP subscribe; DMs vulnerable; entities/hashes leaked | Central `PermissionService` (`@PreAuthorize`), declarative `StompSecurityConfig` (`denyAll` default), DTO-only controller boundary enforced by ArchUnit |
| **Kafka & Consumer** | External unmanaged consumer dropping failed saves; sync blocking Kafka sends stalled STOMP | In-repo `consumer` + shared `contract` (`MessageCreatedV1`); transactional `outbox` + advisory-locked `OutboxRelay` + per-instance `MessageFanOut`; idempotent JDBC insert, retries, DLT, health/metrics |
| **Data Model** | Hibernate `ddl-auto=update`, naive `LocalDateTime`, DMs pinned to server 1, racy invites, `@Data` entities | Flyway `V1`–`V8` (`ddl-auto=validate`), UTC `Instant`/`timestamptz(6)`, `channel_members` table, cascading deletes, cursor pagination, atomic/reusable invites, ID-based equality, opt-in seeder |
| **API & Errors** | Ad-hoc `RuntimeException`s (500s), swallowed STOMP errors, missing validation, dual `UserService`, broken axios routes | RFC 7807 `ProblemDetail` + `ErrorMessage` on `/user/queue/errors`, Bean Validation, case-insensitive names, after-commit `ChatBroadcast`, single `UserService`, bounded `@Async`, committed OpenAPI 3.1.0 + typed `openapi-fetch` client |
| **Auth & Sessions** | Broken refresh flow, token confusion, long-lived localStorage tokens, sockets outlived logout, no rate limits | 15m in-memory access JWT + rotating HttpOnly refresh cookie w/ reuse revocation & CSRF header, Redis token-bucket rate limits, scheduled socket expiry/sign-out closure, unified CORS/WS origins, HSTS |
| **Real-Time & Presence** | Redis keyspace notifications never fired (users stuck online), global `/topic/status`, Redux + duplicate subscriptions | Atomic Lua sorted-set presence + 1s sweeper + 8s disconnect grace, friend-scoped `/user/queue/presence`, members-only channel topic, versioned `WsEvent` envelope, ref-counted singleton STOMP manager, React Query as sole server state |
| **Scaling & Ops** | Single-instance in-memory broker, Spring Boot 3.2.2 / jjwt 0.11.5, custom `/health`, `show-sql`, no metrics/tracing | Redis pub/sub `ClusterBus`, 2-replica compose stack behind nginx, Boot 3.5.16 / jjwt 0.12.7 / springdoc 2.8.14, Actuator `/livez`/`/readyz` + Prometheus (port 9091), ECS JSON logs, opt-in OTel tracing |

---

## Milestone Overview

| Milestone | Commit(s) | Date | Theme | Bug / Security IDs | Files (A/M/D/R) | Line Delta |
|---|---|---|---|---|---|---|
| [M0](#m0--green-build-secrets-out-and-ci) | `238dd64`, `5bb686d` | 2026-11-25 | Green build, secrets out, hygiene, CI | B07, B08, B09, B38, B50, S6 *(+ S2 compile)* | 39 *(4/21/14/0)* | +609 / −2,912 |
| [M1](#m1--central-authorization-dto-boundary-and-dm-safety) | `d5b3297` | 2026-11-25 | Central authz, DTO boundary, DM safety | B01–B06, B11, B36, B39, S1, S2, S3, S5 *(B12 interim; B29/B46/B47 partial)* | 45 *(10/33/2/0)* | +1,176 / −738 |
| [M2](#m2--in-repo-kafka-consumer-and-shared-contract) | `5d2fcbd` | 2026-11-26 | In-repo consumer, contract, non-blocking sends | B19, B50, B52–B55, B57 | 24 *(13/10/1/0)* | +616 / −150 |
| [M3](#m3--flyway-migrations-dm-participants-and-time) | `71efe02` | 2026-11-26 | Flyway, `channel_members`, `Instant`, invites | B12, B13, B20, B21, B23, B24, B35, B37 *(B55 aligned)* | 63 *(12/48/3/0)* | +1,085 / −423 |
| [M4](#m4--api-contract-validation-and-error-model) | `607882a` | 2026-11-26 | `ProblemDetail`, validation, after-commit WS, OpenAPI | B22, B28, B29, B40, B42, B44–B46, B48, B59, B60 | 105 *(19/76/10/0)* | +4,487 / −2,358 |
| [M5](#m5--sessions-refresh-rotation-and-bounded-sockets) | `e6a1dcc` | 2026-11-26 | Refresh rotation, revocable logins, rate limits | B16, B17, B34, S4, S7 *(B33 partial)* | 43 *(12/30/1/0)* | +1,095 / −592 |
| [M6](#m6--reliable-scoped-real-time-and-client-state) | `aa40718` | 2026-11-26 | Atomic presence, scoped topics, React Query | B14, B15, B18, B25–B27, B30–B33, B41, B43, B47, B49, B51 | 97 *(26/53/18/0)* | +2,572 / −2,400 |
| [M7](#m7--transactional-outbox-fan-out-and-operable-consumer) | `f6f69bb` | 2026-11-26 | Transactional outbox, fan-out, consumer ops | B10, B56, B58 | 24 *(8/12/3/1)* | +546 / −181 |
| [M8](#m8--multi-instance-scaling-observability-and-hardening) | `95a690f` | 2026-11-26 | `ClusterBus`, probes, metrics, upgrades, CI scans | *(no assigned bug IDs)* | 41 *(9/31/1/0)* | +1,238 / −1,063 |

```mermaid
flowchart LR
  M0["M0: Green build & secrets"] --> M1["M1: Security & authz"]
  M0 --> M2["M2: Consumer & contract"]
  M1 --> M3["M3: Flyway & data model"]
  M3 --> M4["M4: API contract & errors"]
  M3 --> M7["M7: Outbox & fan-out"]
  M2 --> M7
  M4 --> M5["M5: Sessions & tokens"]
  M5 --> M6["M6: Reliable real-time"]
  M6 --> M8["M8: Multi-instance & ops"]
  M7 --> M8
```

---

## Master Bug & Security Coverage Table

All 60 defects (`B01`–`B60`) and 7 security findings (`S1`–`S7`) from `docs/PLAN.md` mapped to their owning milestone and commits.

| ID | Title | Severity | Owner (Commit) | Earlier / Partial | Notes |
|---|---|---|---|---|---|
| B01 | Password hashes are returned by the API | Critical | M1 (`d5b3297`) | — | DTO boundary + `@JsonIgnore` + ArchUnit |
| B02 | Any account can be overwritten via `POST /api/users` | Critical | M1 (`d5b3297`) | — | Endpoint deleted |
| B03 | Server membership endpoints have no authorization | Critical | M1 (`d5b3297`) | — | `@PreAuthorize` via `PermissionService` (admin-only add) |
| B04 | Channels have no read or write authorization | Critical | M1 (`d5b3297`) | — | HTTP + STOMP authz + `MessageService.sendMessage` |
| B05 | Any message can be rewritten | Critical | M1 (`d5b3297`) | — | `isMessageAuthor` + `UpdateMessageRequest` (content only) |
| B06 | Plaintext passwords are written to the log | Critical | M1 (`d5b3297`) | — | `AuthController` logs `username` only; `LoginRequest` drops `@Data` |
| B07 | Signing secret and SonarCloud token are committed | Critical | M0 (`238dd64`) | — | Moved to env; old values still need rotation in history |
| B08 | The backend does not compile | Critical | M0 (`238dd64`) | — | Added `spring-boot-starter-data-redis` |
| B09 | Two test classes do not compile | Critical | M0 (`238dd64`) | — | Updated 5 stale test classes (+ `UserServiceTest` import) |
| B10 | Kafka-profile persistence depends on an unmanaged external service | Medium | M7 (`f6f69bb`) | — | Consumer Dockerfile, compose service, health/probes |
| B11 | DMs are delivered to the wrong username | High | M1 (`d5b3297`) | — | Server-derived recipient + exact username in UI |
| B12 | DM recipient and channel are client-controlled | High | M3 (`71efe02`) | M1 (`d5b3297`) | Interim `DmKey` parsing in M1; `channel_members` in M3 |
| B13 | DMs are pinned to server 1 | High | M3 (`71efe02`) | — | `V4__dm_participants.sql` + `POST /api/dms/{userId}` |
| B14 | Presence never reaches OFFLINE | High | M6 (`aa40718`) | — | Sorted-set `SWEEP` Lua script + 1s `PresenceSweeper` |
| B15 | Presence is visible to everyone | High | M6 (`aa40718`) | — | `/user/queue/presence` + `canSeePresence` |
| B16 | Token refresh is broken end to end | High | M5 (`e6a1dcc`) | — | Cookie rotation + `authorizedFetch` retry + `navigator.locks` |
| B17 | Access tokens are accepted as refresh tokens | High | M5 (`e6a1dcc`) | — | `typ` / `sid` / `jti` claims + `TokenType` verification |
| B18 | `ChatArea` leaks a subscription on every render | High | M6 (`aa40718`) | — | Ref-counted `SubscriptionManager` + `useStompSubscription` |
| B19 | A Kafka outage stalls all WebSocket traffic | High | M2 (`5d2fcbd`) | — | Async `kafkaSendExecutor` + short timeouts (later `OutboxRelay` in M7) |
| B20 | Message times are wrong outside UTC | Medium | M3 (`71efe02`) | — | `Instant` + `timestamptz(6)` + `jdbc.time_zone=UTC` |
| B21 | `DELETE /api/messages/{id}` can never succeed | Medium | M3 (`71efe02`) | — | Marked fixed; covered by `DataModelTest` *(no prod edit in `71efe02`)* |
| B22 | `PUT /api/servers/{id}/roles/{roleId}` can never succeed | Medium | M4 (`607882a`) | — | Renamed to `PUT /api/servers/{serverId}/members/{userId}/role` |
| B23 | Servers cannot be deleted | Medium | M3 (`71efe02`) | — | `V5__server_deletion_cascades.sql` (`ON DELETE CASCADE`) |
| B24 | DM view hangs or mislabels | Medium | M3 (`71efe02`) | — | Rewrote `DirectMessage.tsx` on `useQuery` + `POST /dms/{id}` |
| B25 | Offline users reappear with their custom status | Medium | M6 (`aa40718`) | — | `PresenceState.resolve` checks liveness before custom override |
| B26 | Active users flicker between ONLINE and IDLE | Medium | M6 (`aa40718`) | — | Activity reported every 15s regardless of current status |
| B27 | Batched status updates are dropped | Medium | M6 (`aa40718`) | — | Direct per-event React Query cache patching in `events.ts` |
| B28 | Messages are broadcast before they are committed | Medium | M4 (`607882a`) | — | `ChatBroadcaster` `@TransactionalEventListener(AFTER_COMMIT)` |
| B29 | Errors map to the wrong HTTP status | Medium | M4 (`607882a`) | M1 (`d5b3297`) | 401/403 in M1; full `ApiException` + `ProblemDetail` in M4 |
| B30 | Channels appear twice after revisiting a server | Medium | M6 (`aa40718`) | — | `addById` dedup in `events.ts` & `useChannels.ts` |
| B31 | Channel creation is broadcast to every user | Medium | M6 (`aa40718`) | — | Scoped to `/topic/servers/{serverId}/channels` |
| B32 | Failed sends are silent | Medium | M6 (`aa40718`) | — | Optimistic pending/failed UI, keep text, error toasts |
| B33 | WebSocket reconnect uses the original token | Medium | M6 (`aa40718`) | M5 (`e6a1dcc`) | `beforeConnect` fresh token in M5; broker heartbeats in M6 |
| B34 | Logout leaves the previous user's data cached | Medium | M5 (`e6a1dcc`) | — | Clears React Query + Redux messages (later `forgetUnconfirmed` in M6) |
| B35 | The seeder creates an unusable account and server | Medium | M3 (`71efe02`) | — | Opt-in (`app.seed.enabled=false`), BCrypt, idempotent |
| B36 | Single-channel endpoints return a lazy entity | Medium | M1 (`d5b3297`) | — | Returned `ChannelDTO.fromEntityWithoutMessages` |
| B37 | Invites are racy, unshareable, and over-created | Medium | M3 (`71efe02`) | — | Atomic `claimUse`, `findReusable`, frontend URL |
| B38 | The CI workflow cannot succeed | Medium | M0 (`238dd64`) | — | New `ci.yml` + rewritten `docker-image.yml` |
| B39 | Channel routes ignore `{serverId}` and allow type changes | Medium | M1 (`d5b3297`) | — | Server-scoped `getChannel`; `UpdateChannelRequest` omits `type` |
| B40 | Frontend calls routes that do not exist | Medium | M4 (`607882a`) | — | OpenAPI contract + generated `openapi-fetch` client |
| B41 | OFFLINE is broadcast twice | Low | M6 (`aa40718`) | — | Deleted `PresenceExpirationListener`; atomic `ANNOUNCE` Lua |
| B42 | `@Async` is bypassed by self-invocation | Low | M4 (`607882a`) | — | Extracted `LastSeenRecorder` bean |
| B43 | Dead presence logic | Low | M6 (`aa40718`) | — | Removed `last_seen` key, `seenDiff`, `IdleProvider.markIdle` |
| B44 | STOMP handler errors are swallowed | Low | M4 (`607882a`) | — | `WebSocketExceptionHandler` → `ErrorMessage` on `/queue/errors` |
| B45 | Missing input validation | Low | M4 (`607882a`) | — | Bean Validation + case-insensitive usernames/emails (`V7`) |
| B46 | No-op and stale endpoints | Low | M4 (`607882a`) | M1 (`d5b3297`) | `PUT /users/{id}/status` removed in M1; `/`, `/api`, `Server.type` in M4 |
| B47 | Latent WebSocket client and interceptor defects | Low | M6 (`aa40718`) | M1 (`d5b3297`) | Null-safe interceptor in M1; `SubscriptionManager` in M6 |
| B48 | Two `UserService` beans | Low | M4 (`607882a`) | — | Deleted `UserServiceImpl` |
| B49 | Event types out of sync | Low | M6 (`aa40718`) | — | Versioned `WsEvent` record + OpenAPI enum exhaustiveness |
| B50 | Infrastructure drift | Low | M0 (`238dd64`, `5bb686d`) | M2 (`5d2fcbd`) | Hygiene & `kafka-init` in M0; Kafka props in M2 |
| B51 | Clean disconnects wait for the heartbeat TTL | Medium | M6 (`aa40718`) | — | `presence:leaving` sorted set with 8s grace period |
| B52 | The consumer drops messages it fails to save | High | M2 (`5d2fcbd`) | — | Registered `@Bean DefaultErrorHandler` + exp backoff + DLT |
| B53 | The consumer's dead-letter setup would fail if wired | Medium | M2 (`5d2fcbd`) | — | `deadLetterTemplate` with `DelegatingByTypeSerializer` |
| B54 | `latest` offset reset loses messages | Medium | M2 (`5d2fcbd`) | — | `auto-offset-reset=earliest` in `consumer.properties` |
| B55 | Two services manage one schema | Medium | M3 (`71efe02`) | M2 (`5d2fcbd`) | JDBC consumer (no DDL) in M2; Flyway test alignment in M3 |
| B56 | Messages are visible before they are stored | Medium | M7 (`f6f69bb`) | — | `OutboxMessageEventPublisher` writes message + `outbox` together |
| B57 | The consumer's packaged jar likely fails to start | Medium | M2 (`5d2fcbd`) | — | Spring Boot plugin without conflicting `application` plugin |
| B58 | Consumer operational gaps | Low | M7 (`f6f69bb`) | — | Actuator probes, `ListenersHealthIndicator`, Prometheus + alerts |
| B59 | `@Async` starts a new thread for every call | Low | M4 (`607882a`) | — | Bounded `ThreadPoolTaskExecutor` (4/4, queue 1000) |
| B60 | Unknown URLs return 500 instead of 404 | Medium | M4 (`607882a`) | — | `GlobalExceptionHandler extends ResponseEntityExceptionHandler` |
| S1 | Clients can publish directly to broker destinations | High | M1 (`d5b3297`) | — | `StompSecurityConfig` `SEND` restricted to `/app/**` |
| S2 | The `docs1` channel authorization does not compile and mis-authorizes DMs | High | M1 (`d5b3297`) | M0 (`238dd64`) | Compile fix in M0; replaced by `PermissionService` in M1 |
| S3 | The frontend logs the sign-up password and tokens | Medium | M1 (`d5b3297`) | — | Logs removed; `esbuild.drop` in production Vite build |
| S4 | WebSocket sessions outlive their token | Medium | M5 (`e6a1dcc`) | — | `StompSessionRegistry` expiry close + frame expiry check |
| S5 | Development services are exposed on every network interface | Medium | M1 (`d5b3297`) | — | All compose ports bound to `127.0.0.1` |
| S6 | Secrets ship inside every jar and image | High | M0 (`238dd64`) | — | Env placeholders + `.env` in `.gitignore` / `.dockerignore` |
| S7 | HSTS is probably not sent behind the TLS proxy | Low | M5 (`e6a1dcc`) | — | `server.forward-headers-strategy=native` |

---

## M0 — Green Build, Secrets Out, and CI

- **Commits:**
  - `238dd64` (2026-11-25) — `fix(m0): green build, secrets from the environment, CI on pull requests` (37 files, +599 / −2,900)
  - `5bb686d` (2026-11-25) — `fix(m0): pass the kafka-init script as one argument (B50)` (2 files, +10 / −12)
- **IDs:** Fixes **B07, B08, B09, B38, B50, S6**; compile-only fix for **S2**.

### Goal & Why
Restore a green backend build and unit tests, stop reading live secrets from tracked files or shipping them in jars/images, untrack build/runtime junk and dead configs, fix Kafka container startup races, baseline existing frontend ESLint errors, and put working CI/secret-scanning workflows in place before any feature or security refactors begin.

### Key Changes & Additions
- **Build & compilation (`B08`, `B09`, `S2`):**
  - Added `org.springframework.boot:spring-boot-starter-data-redis` to `build.gradle` (`B08`).
  - Compile-only `S2` fixes: changed `MessageController` `messageId` `@PathVariable` from `Long` to `String`; dropped `ChannelType.GROUP_DM` branch and `isParticipantInGroupDm` from `ChannelAuthorizationService`.
  - Updated 5 stale test classes to compile (`ChannelServiceTest`, `InviteServiceTest`, `MessageServiceTest`, `ServerServiceTest`, full rewrite of `UserStatusServiceTest` against Redis presence API) plus unused-import addition in `UserServiceTest` (`B09`).
- **Secrets & environment config (`B07`, `S6`):**
  - `application.properties`: added `spring.config.import=optional:file:.env[.properties]`; replaced literal DB/JWT/Redis secrets with `${DB_PASSWORD}`, `${JWT_SECRET}`, and `${REDIS_PASSWORD:}`.
  - `build.gradle`: deleted hardcoded `sonar.token`.
  - `docker-compose.yml`: required env vars (`${DB_PASSWORD:?...}`, `${PGADMIN_PASSWORD:?...}`, `${REDIS_PASSWORD:?...}`) and switched Redis startup/healthcheck to `REDISCLI_AUTH`.
  - Added `.env.example` (placeholders only) and `.gitleaks.toml` (allowlisting RFC 6455 sample key and local untracked dirs). Added `.env` to `.gitignore` and `.dockerignore` (plus `data/` and `*.db` in `.gitignore`).
  - Deleted `frontend/src/test_command` (held a WireGuard private key).
- **Hygiene & infrastructure (`B50`):**
  - Mounted `kafka-data:/var/lib/kafka/data`, added Kafka healthcheck (`kafka-broker-api-versions`), replaced `kafka-init`'s `sleep 10` with `condition: service_healthy` (`238dd64`), then wrapped `kafka-init`'s script as one YAML list element (`- >-`) so `/bin/sh -c` executes the full command (`5bb686d`).
  - Deleted inert `spring.h2.console.*`, `spring.websocket.max-*-message-size`, and `spring.cache.*` properties.
- **CI workflows (`B38`):**
  - Added `.github/workflows/ci.yml` (`backend`, `frontend`, and `secrets` gitleaks v8.30.1 jobs, least-privilege `contents: read`).
  - Rewrote `.github/workflows/docker-image.yml` using actions v3–v6, Temurin 17, `main`-only push, `sha`/`latest` tags, and `DOCKERHUB_USERNAME`/`DOCKERHUB_TOKEN`.
- **Frontend lint baseline:**
  - Upgraded `eslint` and `@eslint/js` from `^9.21.0` to `^9.39.5` to enable ESLint suppressions and generated `frontend/eslint-suppressions.json` so only *new* lint errors fail CI.

### File-by-File Changes

#### Commit `238dd64` — Individual Files (26)

| Status | File | What Changed | Why |
|---|---|---|---|
| M | `.dockerignore` | Added `.env` | Keep local secrets out of Docker images (S6) |
| A | `.env.example` | Template for `JWT_SECRET`, `DB_PASSWORD`, `REDIS_PASSWORD`, `PGADMIN_PASSWORD`, commented `SONAR_TOKEN` | Document required env vars safely (B07, S6) |
| A | `.github/workflows/ci.yml` | PR/`main` workflow with `backend`, `frontend`, and `secrets` (gitleaks v8.30.1) jobs | Gate PRs on builds, lint, and secret scans (B38) |
| M | `.github/workflows/docker-image.yml` | Rewrote with v3–v6 actions, Temurin 17, `main`-only push, `sha`/`latest` tags | Fix broken Docker publish workflow (B38) |
| M | `.gitignore` | Removed stray `git rm` line; added `.env`, `data/`, `*.db` | Keep secrets and local DB files untracked (B50) |
| A | `.gitleaks.toml` | Extended defaults; allowlisted RFC 6455 sample key and local untracked dirs | Prevent false positives in gitleaks scans |
| M | `CLAUDE.md` | Added Git workflow rules; updated commands, build state, and secret warnings | Align repo docs with M0 |
| M | `build.gradle` | Deleted hardcoded `sonar.token`; added `spring-boot-starter-data-redis` | Remove secret (B07) and fix compile (B08) |
| D | `build_jar_command.txt` | Deleted obsolete `-x test -x pmdMain -x pmdTest` note | Normal `./gradlew build` works again (B50) |
| D | `docker-compose-bkp.yml` | Deleted backup compose file (MySQL, port 8082, hardcoded password) | Remove dead config (B50) |
| M | `docker-compose.yml` | Env-substituted DB/pgAdmin/Redis passwords, `REDISCLI_AUTH` healthcheck, `kafka-data` volume, health-gated `kafka-init` | Remove hardcoded passwords (B07, S6) and fix Kafka race (B50) |
| M | `docs/BUGS.md` | Updated statuses for B07, B08, B09, B38, B50 | Track M0 progress |
| M | `docs/PLAN.md` | Added M0 status note; checked off build/secrets/hygiene items | Track M0 completion |
| M | `frontend/package.json` | Bumped `@eslint/js` and `eslint` `^9.21.0` → `^9.39.5` | Enable ESLint suppressions baseline |
| D | `frontend/src/test_command` | Deleted file containing a WireGuard private key | Remove leaked key from working tree (B07, S6) |
| M | `src/main/java/com/discordclone/controller/MessageController.java` | Changed `messageId` `@PathVariable` `Long` → `String` on edit/delete | Match UUID IDs so controller compiles (S2) |
| M | `src/main/java/com/discordclone/security/ChannelAuthorizationService.java` | Removed `ChannelType.GROUP_DM` branch & `isParticipantInGroupDm`; fixed imports | Compile fix against current `ChannelType` (S2) |
| M | `src/main/resources/application.properties` | Added `.env` import; env placeholders for DB/JWT/Redis; dropped inert `h2`/`websocket`/`cache` props | Load secrets from env (B07, S6); remove dead config (B50) |
| D | `src/main/resources/application1.properties` | Deleted unused 121-line duplicate properties file | Dead config ignored by Spring (B50) |
| M | `src/test/java/com/discordclone/service/ChannelServiceTest.java` | Added `UserService`/`WebSocketPublisher` mocks; updated to `ChannelPayload` and `UnauthorizedException` | Fix compilation (B09) |
| M | `src/test/java/com/discordclone/service/InviteServiceTest.java` | Migrated `Member` builder to `MemberId`; updated repo stubs; added `anyString` import | Fix compilation (B09) |
| M | `src/test/java/com/discordclone/service/MessageServiceTest.java` | Added `MessagePersistenceService`/`MessageEventPublisher` mocks (6-arg ctor) and String ID `"message-1"` | Fix compilation (B09) |
| M | `src/test/java/com/discordclone/service/ServerServiceTest.java` | Migrated `Member` builder to `MemberId` and `ServerPayload` | Fix compilation (B09) |
| M | `src/test/java/com/discordclone/service/UserServiceTest.java` | Added `import static org.mockito.ArgumentMatchers.anyLong;` | Test import cleanup alongside B09 |
| M | `src/test/java/com/discordclone/service/UserStatusServiceTest.java` | Rewrote tests against Redis-backed presence API | Replace removed `updateUserStatus` calls (B09) |
| D | `updated-docker-compose.yml` | Deleted unused compose file (MySQL, port 8082, Jenkins stub) | Remove dead config (B50) |

#### Commit `238dd64` — Grouped Bulk / Generated / Junk Files (11)

| Status | Pattern / Category | Count | Details |
|---|---|---|---|
| D | `.DS_Store` | 1 | Untracked macOS metadata binary (`6,148 → 0` bytes) (B50) |
| D | `build/libs/*` | 1 | Untracked stale jar `discord-clone-0.0.1-SNAPSHOT.jar` (`52.8 MB → 0`) (B50) |
| D | `data/*` | 2 | Untracked H2 DB files (`dev_database.mv.db`, `dev_database.trace.db`, `−2,194` lines) (B50) |
| D | `node_modules/*` | 5 | Untracked root `.package-lock.json` and 4 `@types/sockjs-client/` files (B50) |
| M | `frontend/package-lock.json` | 1 | Lockfile churn (`161 ±` lines) for ESLint `9.21.0 → 9.39.5` |
| A | `frontend/eslint-suppressions.json` | 1 | Generated baseline of pre-existing lint errors (`+145` lines) |

#### Commit `5bb686d` — All Files (2)

| Status | File | What Changed | Why |
|---|---|---|---|
| M | `docker-compose.yml` | Changed `kafka-init` `command` from multiline quoted scalar to single YAML list item (`- >-`) | Pass entire script as one `/bin/sh -c` argument (B50) |
| M | `docs/PLAN.md` | Checked off `kafka-data`/`kafka-init`; updated M0 status | Record local verification |

### Deletions & Removals
- 14 files deleted (`build_jar_command.txt`, `docker-compose-bkp.yml`, `updated-docker-compose.yml`, `application1.properties`, `frontend/src/test_command`, `.DS_Store`, `build/libs/*.jar`, 2 `data/*` files, 5 `node_modules/*` files).
- Removed hardcoded `sonar.token`, hardcoded DB/JWT/Redis credentials, `kafka-init` `sleep 10`, inert properties, `GROUP_DM` branch, and stray `git rm` line in `.gitignore`.

### Verification & Caveats
- `238dd64` notes Gradle container build, frontend lint/build, and `gitleaks` passed; CI workflows, compose, and app startup were not yet verified in `238dd64`, then verified locally in `5bb686d` (`PLAN.md`). GitHub Actions have not run on GitHub yet.
- Old JWT secret, SonarCloud token, and WireGuard key remain in git history and **must be rotated/revoked**.
- `spring.data.redis.password` keeps an empty fallback (`${REDIS_PASSWORD:}`), whereas `DB_PASSWORD` and `JWT_SECRET` have none. Frontend `npm run build` still ignored `tsc` errors until M4.

---

## M1 — Central Authorization, DTO Boundary, and DM Safety

- **Commit:** `d5b3297` (2026-11-25) — `fix(m1): central authorization, DTO boundary and server-derived DM delivery` (45 files, +1,176 / −738)
- **IDs:** Fixes **B01–B06, B11, B36, B39, S1, S2, S3, S5**; interim **B12** (via `DmKey`); partial **B29, B46, B47**.

### Goal & Why
Close the critical and high authorization, data-exposure, and DM-routing holes across HTTP, STOMP/WebSocket, and the frontend in one centralized policy, backed by ArchUnit and Testcontainers integration tests.

### Key Changes & Additions
- **Central HTTP authorization (`B03`, `B04`, `B39`, `B29` partial, `S2`):**
  - Replaced broken `ChannelAuthorizationService` with `PermissionService` (`@Service("perm")`, read-only tx): `isServerMember`, `isServerAdmin`, `isServerOwner`, `canAddMember` (admin/owner only — deviation from plan), `canRemoveMember`, `isChannelMember`, DM-first `hasAccess` (parses `DmKey` before checking server membership), and `isMessageAuthor`.
  - Added `@PreAuthorize` across `ServerController`, `ChannelController`, `MessageController`, and `InviteController`.
  - Scoped `ChannelService.getChannel(serverId, channelId)` to reject DMs/null servers/mismatched server IDs; filtered DMs from `getServerChannels`; omitted `type` from `UpdateChannelRequest` (`B39`).
  - Added `HttpStatusEntryPoint(UNAUTHORIZED)` in `SecurityConfig` and mapped `AccessDeniedException`/`ChannelAccessDeniedException` to `403` in `GlobalExceptionHandler`, replacing deleted `UnauthorizedException` (`B29` partial).
- **Central STOMP authorization (`B04`, `B47` partial, `S1`, `S2`):**
  - Added `StompSecurityConfig` (`@EnableWebSocketSecurity`): restricts `SEND` to `/app/**` (`S1`), validates numeric channel IDs (blocking wildcards) via `channelMember(permissions)`, authorizes listed topics/queues, defaults `.anyMessage().denyAll()`, and provides a deliberate no-op `csrfChannelInterceptor` (bearer header auth).
  - Ordered `WebSocketConfig` at `HIGHEST_PRECEDENCE + 99` so `WebSocketAuthInterceptor` (slimmed from 196 → 39 lines, removing `auth.getName()` null dereference and commented-out code) runs first on `CONNECT`.
- **DTO boundary & account safety (`B01`, `B02`, `B05`, `B36`, `B46` partial):**
  - Added validated records `UpdateChannelRequest`, `UpdateMessageRequest`, and `UpdateServerRequest`.
  - Eliminated `@Entity` inputs/outputs on all controllers (returning `UserDTO`, `ServerDTO`, `ChannelDTO.fromEntityWithoutMessages`, `MessageResp`, or empty `200`). Removed `MessageResp.Author.email` and added `@JsonIgnore` + `@ToString.Exclude` to `User.password`.
  - Deleted `POST /api/users` (`B02`) and `PUT /api/users/{id}/status` (`B46` partial).
  - Added `ControllerBoundaryTest` (ArchUnit) banning `@Entity` anywhere in `@RestController` signatures, arrays, or generics.
- **Server-derived DM delivery (`B11`, `B12` interim, `S2`):**
  - Added `DmKey` record (`dm-{minId}-{maxId}`). `MessageService.sendMessage` forces `dm`/`receiver` server-side from `DmKey.otherThan(senderId)` and rejects blocked pairs. Frontend passes exact `friend?.username` instead of `.toLowerCase().trim()`.
- **Logging & network exposure (`B06`, `S3`, `S5`):**
  - `AuthController` logs `username={}` only; `LoginRequest` replaces `@Data` with `@Getter`/`@Setter`.
  - Removed signup/login credential `console.log` calls in `AuthProvider.tsx`/`auth.service.ts`; `vite.config.ts` drops `console`/`debugger` in production builds.
  - Bound all 5 `docker-compose.yml` ports (`5432`, `5050`, `6379`, `9092`, `8085`) to `127.0.0.1` (`S5`).

### File-by-File Changes (all 45 files)

| Status | File | What Changed | Why |
|---|---|---|---|
| M | `CLAUDE.md` | Updated Docker/Testcontainers, STOMP, `PermissionService`, `DmKey`, and ArchUnit notes | Keep docs aligned with M1 |
| M | `build.gradle` | Pinned `testcontainers.version=1.21.4`; added Testcontainers (`junit-jupiter`, `postgresql`, boot integration) and `archunit-junit5:1.3.0` | Enable real-infra & ArchUnit tests |
| M | `docker-compose.yml` | Bound ports `5432`, `5050`, `6379`, `9092`, `8085` to `127.0.0.1` | Stop exposing dev services on all interfaces (S5) |
| M | `docs/BUGS.md` | Marked B01–B06, B11, B36, B39 fixed; B12 interim; B29/B46/B47 partial | Track bug status |
| M | `docs/PLAN.md` | Ticked M1 tasks; recorded deviations (admin-only add, Testcontainers, skipped `B22` route) | Track milestone status |
| M | `docs/SECURITY.md` | Marked S1, S2, S3, S5 fixed | Track security closures |
| M | `frontend/src/components/chat/ChatArea.tsx` | Added optional `receiver?: string`; stopped lowercasing/trimming `name` | Preserve exact mixed-case DM usernames (B11) |
| M | `frontend/src/components/chat/DirectMessage.tsx` | Passed `receiver={friend?.username}` to `ChatArea` | Supply exact registered username (B11) |
| M | `frontend/src/providers/AuthProvider.tsx` | Removed 3 `console.log` calls in `signup` | Stop logging plaintext password/response (S3) |
| M | `frontend/src/services/auth.service.ts` | Removed `console.log(response.data)` in `login` | Stop logging tokens (S3) |
| M | `frontend/vite.config.ts` | Mode-aware config dropping `console` and `debugger` in `production` | Strip debug logs from prod bundles (S3) |
| M | `src/main/java/com/discordclone/config/WebSocketConfig.java` | Added `@Order(Ordered.HIGHEST_PRECEDENCE + 99)` | Authenticate `CONNECT` before Spring Security check |
| M | `src/main/java/com/discordclone/controller/AuthController.java` | Logged `username={}` only on `/register` and `/login` | Stop logging plaintext passwords (B06) |
| M | `src/main/java/com/discordclone/controller/ChannelController.java` | Added `@PreAuthorize`; returned `ChannelDTO`; used `UpdateChannelRequest`; removed commented DM code | Enforce channel authz & DTO boundary (B04, B36, B39) |
| M | `src/main/java/com/discordclone/controller/FriendController.java` | `blockUser` returns empty `200 OK` instead of `Friendship` entity | DTO boundary (B01) |
| M | `src/main/java/com/discordclone/controller/InviteController.java` | Added `isServerMember` `@PreAuthorize` on `createInvite`; returned `ServerDTO` | Central authz & DTO boundary (B01, B03) |
| M | `src/main/java/com/discordclone/controller/MessageController.java` | Added `@PreAuthorize`; `UpdateMessageRequest` → `MessageResp`; removed `ChannelRepository` and manual checks | Central authz, DTO boundary, safe edits (B01, B04, B05, S2) |
| M | `src/main/java/com/discordclone/controller/ServerController.java` | Added `@PreAuthorize`; returned `ServerDTO`; used `UpdateServerRequest` | Central authz & DTO boundary (B01, B03) |
| M | `src/main/java/com/discordclone/controller/UserController.java` | Returned `UserDTO` on 4 GETs; deleted `POST /api/users` and `PUT /api/users/{id}/status` | Stop hash leak (B01), overwrite (B02), no-op endpoint (B46) |
| M | `src/main/java/com/discordclone/dto/MessageResp.java` | Removed `email` from `Author` | Stop exposing author email in message payloads |
| M | `src/main/java/com/discordclone/exception/GlobalExceptionHandler.java` | Mapped `ChannelAccessDeniedException` + `AccessDeniedException` to `403` | Proper authz status code (B29 partial) |
| D | `src/main/java/com/discordclone/exception/UnauthorizedException.java` | Deleted `401`-annotated exception | Replaced by Spring `AccessDeniedException` (`403`) |
| M | `src/main/java/com/discordclone/model/User.java` | Added `@JsonIgnore` and `@ToString.Exclude` to `password` | Defense-in-depth against hash leaks (B01, B06) |
| M | `src/main/java/com/discordclone/payload/LoginRequest.java` | Replaced `@Data` with `@Getter`/`@Setter` | Prevent `toString()` leaking passwords (B06) |
| A | `src/main/java/com/discordclone/payload/UpdateChannelRequest.java` | Validated record (`name`, `description`, no `type`) | Block channel type mutation (B39) |
| A | `src/main/java/com/discordclone/payload/UpdateMessageRequest.java` | Validated record (`content` max 4000) | Restrict message edits to content (B05) |
| A | `src/main/java/com/discordclone/payload/UpdateServerRequest.java` | Validated record (`name`, `description`) | DTO boundary for server edits |
| D | `src/main/java/com/discordclone/security/ChannelAuthorizationService.java` | Deleted broken `docs1` draft | Parsed `_` instead of `dm-min-max` (S2) |
| A | `src/main/java/com/discordclone/security/PermissionService.java` | `@Service("perm")` central policy (server, channel, DM-first, message author) | Single source of authorization (B03, B04, S2) |
| M | `src/main/java/com/discordclone/security/SecurityConfig.java` | Added `HttpStatusEntryPoint(UNAUTHORIZED)` | Return 401 unauthenticated vs 403 denied (B29 partial) |
| A | `src/main/java/com/discordclone/security/StompSecurityConfig.java` | `@EnableWebSocketSecurity`, numeric channel guard, `/app/**` send rule, `denyAll` default, no-op CSRF | Declarative STOMP authz (B04, S1, S2) |
| M | `src/main/java/com/discordclone/security/WebSocketAuthInterceptor.java` | Slimmed 196 → 39 lines; `CONNECT` bearer auth only; removed dead/buggy branches | Fix null principal dereference (B47 partial) |
| M | `src/main/java/com/discordclone/service/ChannelService.java` | `AccessDeniedException`; `DmKey.of`; server-scoped `getChannel`; filtered DMs; dropped `type` edit | Fix B39, B29 partial, DM isolation |
| A | `src/main/java/com/discordclone/service/DmKey.java` | Record `DmKey(first, second)` with regex `dm-(\\d{1,18})-(\\d{1,18})` | Interim DM key parsing (B12, S2) |
| M | `src/main/java/com/discordclone/service/MessageService.java` | `hasAccess` check, `resolveDelivery` (block checks + server-forced `dm`/`receiver`), ID-based edits/deletes, `MessageResp` broadcast | Fix B04, B05, B11, B12 interim |
| M | `src/main/java/com/discordclone/service/ServerService.java` | `AccessDeniedException` on authz failures; accepted `UpdateServerRequest` | Fix B29 partial & DTO boundary |
| M | `src/main/java/com/discordclone/service/UserService.java` | Removed no-op `updateUserStatus` | Cleanup dead method (B46 partial) |
| A | `src/test/java/com/discordclone/architecture/ControllerBoundaryTest.java` | ArchUnit rule forbidding `@Entity` in `@RestController` params/returns/generics | Prevent regression of B01 |
| A | `src/test/java/com/discordclone/integration/AuthorizationMatrixTest.java` | 20-endpoint caller matrix (`OWNER`, `MEMBER`, `STRANGER`, anon) + 4 targeted security tests | Verify HTTP authz & B01–B05/B39 |
| A | `src/test/java/com/discordclone/integration/IntegrationTest.java` | Abstract `@SpringBootTest(RANDOM_PORT)` base with Postgres 16 + Redis 7 Testcontainers | Shared real-infra integration test base |
| A | `src/test/java/com/discordclone/integration/StompSecurityTest.java` | 6 STOMP security tests (token, member, stranger, wildcard, broker send, forged DM) | Verify `StompSecurityConfig`, S1, B11, B12 |
| M | `src/test/java/com/discordclone/service/ChannelServiceTest.java` | Updated for `AccessDeniedException`, server-scoped routes, `UpdateChannelRequest`; added cross-server & DM-filter tests | Match refactored `ChannelService` |
| M | `src/test/java/com/discordclone/service/MessageServiceTest.java` | Added `FriendshipRepository`/`PermissionService` mocks + access/DM/block tests | Cover B04, B05, B12 interim |
| M | `src/test/java/com/discordclone/service/ServerServiceTest.java` | Updated `updateServer` calls to `UpdateServerRequest` | Match refactored signature |
| M | `src/test/java/com/discordclone/service/UserServiceTest.java` | Removed `updateUserStatus_Success` | Match deleted method |

### Deletions & Removals
- Deleted files: `UnauthorizedException.java`, `ChannelAuthorizationService.java`.
- Deleted endpoints/methods: `POST /api/users`, `PUT /api/users/{id}/status`, `UserService.updateUserStatus`, `ChannelService.checkUserIsMember`, `ChannelService.getChannelById`, `MessageService.getChannelMessages1`, `MessageService.getMessageById`, `MessageResp.Author.email`, `WebSocketAuthInterceptor` `SUBSCRIBE`/`SEND`/commented blocks, 4 credential-logging `console.log` calls.

### Verification & Caveats
- Added `ControllerBoundaryTest`, `AuthorizationMatrixTest`, and `StompSecurityTest` (`./gradlew build` now requires Docker for Testcontainers).
- `PUT /api/servers/{serverId}/roles/{roleId}` stayed skipped in `AuthorizationMatrixTest` until M4 (`B22`). `MessageController.editMessage` retained an unused `@CurrentUser` parameter. Presence reads stayed open until M6 (`B15`). Non-secret dev `console.log`s remained in `auth.service.ts` (stripped in prod).

---

## M2 — In-Repo Kafka Consumer and Shared Contract

- **Commit:** `5d2fcbd` (2026-11-26) — `feat(m2): bring the Kafka consumer into the repository and stop losing messages` (24 files, +616 / −150)
- **IDs:** Fixes **B19, B50, B52–B55, B57**.

### Goal & Why
Stop silently dropping messages on the Kafka path by absorbing the external `message-consumer-service` into this repository as the `consumer` Gradle subproject, sharing a compile-time event record (`contract`), adding idempotent JDBC inserts with exponential backoff and a dead-letter topic, removing schema management from the consumer, letting Spring Boot auto-configure producers from properties, and keeping blocking sends off STOMP inbound threads.

### Key Changes & Additions
- **Multi-module Gradle & contract:** Added `include 'contract', 'consumer'` in `settings.gradle`. Created `contract` (`java-library`) with `MessageCreatedV1(id, channelId, content, timestamp, author)` and constants `TOPIC = "message-events"`, `DEAD_LETTER_TOPIC = "message-events-dlt"`, `PARTITIONS = 4`.
- **In-repo `consumer` module (`B52–B55`, `B57`):**
  - Spring Boot plugin without conflicting `application` plugin (`B57`).
  - `ConsumerApplication` loads `--spring.config.name=consumer`.
  - `consumer.properties`: `web-application-type=none`, `auto-offset-reset=earliest` (`B54`), manual record ack, `ErrorHandlingDeserializer` + `JsonDeserializer` (`use.type.headers=false`, trusted package `com.discordclone.contract`), fast-fail DB timeouts (`connection-timeout=5000`, `socketTimeout=10`).
  - `MessageStore`: JDBC `INSERT ... ON CONFLICT (id) DO NOTHING` (no JPA/DDL — app alone owns schema, `B55`), throwing `InvalidEventException` on null required fields.
  - `KafkaConfig`: declares both 4-partition topics, `deadLetterTemplate` using `DelegatingByTypeSerializer` (`B53`), and registers `@Bean DefaultErrorHandler` (`B52`) with `DeadLetterPublishingRecoverer` + exponential backoff (5 retries, 1s→30s, skipping `InvalidEventException` & `DataIntegrityViolationException`).
- **Producer config & non-blocking sends (`B19`, `B50`):**
  - Deleted `KafkaProducerConfig.java` (suppressed Boot auto-config, hardcoded `localhost:9092`).
  - Cleaned inert `app.kafka.enabled` flags; set `max.block.ms=1500`, `request.timeout.ms=5000`, `delivery.timeout.ms=10000`.
  - Added single-threaded bounded `KafkaSendConfig` (`kafkaSendExecutor`, queue 500); `KafkaMessageEventPublisher` dispatches off STOMP thread and notifies `/user/queue/errors` on rejection/failure.
- **Infrastructure & tests:** `kafka-init` creates both `message-events` and `message-events-dlt` with `|| exit 1`. Added `PersistenceTest` (Postgres 16 + Kafka 7.5.3 Testcontainers) and `KafkaOutageTest` (broker `localhost:1`).

### File-by-File Changes (all 24 files)

| Status | File | What Changed | Why |
|---|---|---|---|
| M | `CLAUDE.md` | Updated Gradle commands, module list, Kafka architecture notes | Match M2 layout |
| M | `build.gradle` | Added `implementation project(':contract')` | Share event schema with root app |
| A | `consumer/build.gradle` | Boot JDBC+Kafka subproject (no `application` plugin), Testcontainers deps | Host consumer in-repo; fix `bootJar` (B57) |
| A | `consumer/src/main/java/com/discordclone/consumer/ConsumerApplication.java` | Main class passing `--spring.config.name=consumer` | Isolate consumer config from root |
| A | `consumer/src/main/java/com/discordclone/consumer/InvalidEventException.java` | Unchecked exception for malformed events | Mark non-retryable validation errors |
| A | `consumer/src/main/java/com/discordclone/consumer/KafkaConfig.java` | Topic beans, `deadLetterTemplate`, `@Bean DefaultErrorHandler` w/ exp backoff | Fix missing handler (B52) & DLT wiring (B53) |
| A | `consumer/src/main/java/com/discordclone/consumer/MessageListener.java` | `@KafkaListener` on `MessageCreatedV1.TOPIC` → `store.save(event)` | Commit offsets only after save/error handling |
| A | `consumer/src/main/java/com/discordclone/consumer/MessageStore.java` | Null checks + `INSERT ... ON CONFLICT (id) DO NOTHING` | Idempotent persistence without DDL (B55) |
| A | `consumer/src/main/resources/consumer.properties` | `earliest`, manual ack, error-handling deserializer, DB timeouts | Prevent lost offsets (B54) and DB hangs |
| A | `consumer/src/test/java/com/discordclone/consumer/PersistenceTest.java` | Testcontainers tests for duplicates, bad events, paused Postgres | Prove zero silent drops |
| A | `consumer/src/test/resources/schema-test.sql` | Minimal `users`/`channels`/`messages` DDL + seed rows | Test fixture *(replaced by Flyway in M3)* |
| A | `contract/build.gradle` | `java-library` module (Java 17) | Compile-time shared contract |
| A | `contract/src/main/java/com/discordclone/contract/MessageCreatedV1.java` | Record + `Author` + topic/partition constants | Single source of Kafka event schema |
| M | `docker-compose.yml` | `kafka-init` creates `message-events` & `message-events-dlt` (`\|\| exit 1`) | Provision DLT topic with matching partitions |
| M | `docs/BUGS.md` | Marked B19, B50, B52–B55, B57 fixed | Track defect closures |
| M | `docs/KAFKA.md` | Added top banner warning doc predates M2 | Flag superseded external-consumer text |
| M | `docs/PLAN.md` | Checked off M2 items + M3's B55 item | Record completion |
| M | `settings.gradle` | Added `include 'contract', 'consumer'` | Register new subprojects |
| D | `src/main/java/com/discordclone/config/KafkaProducerConfig.java` | Deleted manual `ProducerFactory`/`KafkaTemplate` config | Stop overriding Boot props & hardcoded localhost (B50) |
| A | `src/main/java/com/discordclone/config/KafkaSendConfig.java` | Bounded single-threaded `kafkaSendExecutor` (queue 500) | Move blocking sends off STOMP threads (B19) |
| M | `src/main/java/com/discordclone/service/KafkaMessageEventPublisher.java` | Used `MessageCreatedV1`, `kafkaSendExecutor`, error notification | Non-blocking send & outage reporting (B19) |
| M | `src/main/resources/application-kafka.properties` | Dropped `app.kafka.enabled`, `retries`, `batch.size`; shortened timeouts | Remove inert flag (B50) & bound blocking (B19) |
| M | `src/main/resources/application-local.properties` | Replaced `app.kafka.enabled=false` with comment | Remove inert flag (B50) |
| A | `src/test/java/com/discordclone/integration/KafkaOutageTest.java` | Unreachable broker (`localhost:1`): 3 sends <1s + `/queue/errors` <3s | Verify B19 |

### Deletions & Removals
- Deleted `KafkaProducerConfig.java`; removed inert `app.kafka.enabled` (both profiles) and redundant `retries`/`batch.size`. External `message-consumer-service` repo noted as superseded.

### Verification & Caveats
- Added `PersistenceTest` (Postgres + Kafka Testcontainers) and `KafkaOutageTest`.
- During a DB outage, records exhausting retries land in `message-events-dlt` (requiring replay, not lost). `MessageCreatedV1` still used `LocalDateTime` until M3 (`B20`). Single-broker `replicas(1)`. `consumer/build.gradle` lacks PMD/JaCoCo.

---

## M3 — Flyway Migrations, DM Participants, and Time

- **Commit:** `71efe02` (2026-11-26) — `feat(m3): Flyway migrations, DM participants, zone-correct time and atomic invites` (63 files, +1,085 / −423)
- **IDs:** Fixes **B12, B13, B20, B21, B23, B24, B35, B37** *(plus **B55** test alignment)*.

### Goal & Why
Put PostgreSQL schema under versioned Flyway migrations (`ddl-auto=validate`), make timestamps timezone-safe (`Instant`/`timestamptz(6)`), model DMs with real participants instead of server ID `1`, enable cascading server deletes, prevent invite races/over-creation, switch message history to cursor pagination, eliminate `@Data` lazy-association bugs on entities, remove friendship N+1 queries, and turn the broken seeder into an opt-in idempotent dev utility.

### Key Changes & Additions
- **Flyway migrations (`V1`–`V5`) & schema ownership (`B23`, `B55`):**
  - Added `org.flywaydb:flyway-core` (root + consumer test); removed unused `com.mysql:mysql-connector-j`. Set `ddl-auto=validate`, `jdbc.time_zone=UTC`, `baseline-on-migrate=true`, `baseline-version=1`.
  - `V1__baseline.sql`: baseline of existing 9 tables, 6 sequences, checks, UQs, and FKs.
  - `V2__indexes_and_constraints.sql`: `idx_messages_channel_ts`, `idx_members_user`, deduplicates `friendships` (`BLOCKED` > `ACCEPTED` > `PENDING`), adds unique `uq_friendship_pair`.
  - `V3__timestamps_with_time_zone.sql`: converts 7 naive timestamp columns to `timestamptz(6)` interpreting legacy values as UTC.
  - `V4__dm_participants.sql`: creates/backfills `channel_members` from `dm_key`, sets `server_id = NULL` for DMs, drops `dm_channels`.
  - `V5__server_deletion_cascades.sql`: replaces 4 Hibernate FKs with named `ON DELETE CASCADE` constraints (`fk_members_server`, `fk_channels_server`, `fk_invites_server`, `fk_messages_channel`).
- **Zone-correct time (`B20`):** Migrated `MessageCreatedV1`, `MessageStore`, 6 entities, 5 DTOs/payloads, and 5 services from `LocalDateTime` to `Instant` (truncated to micros in `MessageService` to match PG `timestamptz(6)` cursors).
- **`channel_members` DM model (`B12`, `B13`, `B24`):**
  - Added `ChannelMember` (`@EmbeddedId Key(channelId, userId)`), `ChannelMemberRepository`, and `DmController` (`POST /api/dms/{userId}`). Deleted unused `DmChannel` & `DmChannelRepository`.
  - `ChannelService.getOrCreateDmChannel` drops server `1`, wraps insert in `TransactionTemplate` with race retry. `DmKey` keeps only `of(long, long)`. `PermissionService.hasAccess` & `MessageService.resolveDmRecipient` query `channel_members`.
  - Rewrote `DirectMessage.tsx` with `useQuery` calling `POST /dms/${friendId}`, fixing hanging/mislabeling (`B24`).
- **Cursor pagination & friendship N+1:** Added `MessagePage(content, hasMore)`, `findLatest`/`findOlderThan` (`JOIN FETCH m.sender`, `Limit`, `(timestamp, id)` ordering). Added `JOIN FETCH`/`@EntityGraph` on `FriendshipRepository`; `blockUser` flips existing row in place to satisfy `uq_friendship_pair`.
- **Atomic, reusable, frontend-linked invites (`B37`):** Added `InviteRepository.claimUse` (atomic `UPDATE ... WHERE uses < maxUses AND expiry > :now`) and `findReusable` (≥ half remaining lifetime). `InviteController` returns `${app.frontend-url}/invite/{code}` and accepts `fresh`. `InviteDialog.tsx` sends `&fresh=true`.
- **Entity equality & opt-in seeder (`B35`):** Replaced `@Data` with `@Getter`/`@Setter` + ID-based `equals`/constant `hashCode` across all 8 JPA entities. Guarded `DataInitializer` behind `@ConditionalOnProperty(app.seed.enabled=true)` (default `false`), using `UserService` (BCrypt), `ServerRepository.findByName`, idempotent steps, and `@Slf4j`.

### File-by-File Changes (all 63 files)

| Status | File | What Changed | Why |
|---|---|---|---|
| M | `.env.example` | Added commented `FRONTEND_URL=` and `SEED_PASSWORD=` | Document invite URL & seeder env vars |
| M | `CLAUDE.md` | Updated DM, Schema, and Gotcha notes | Match Flyway/`channel_members`/`Instant` |
| M | `build.gradle` | Added `flyway-core`; removed `mysql-connector-j` | Enable Flyway; drop unused MySQL driver |
| M | `consumer/build.gradle` | Added `testImplementation 'org.flywaydb:flyway-core'` | Run consumer tests on real migrations (B55) |
| M | `consumer/src/main/java/com/discordclone/consumer/MessageStore.java` | `atOffset(ZoneOffset.UTC)` instead of `Timestamp.valueOf` | Write UTC offset into `timestamptz(6)` (B20) |
| M | `consumer/src/test/java/com/discordclone/consumer/PersistenceTest.java` | Uses `../src/main/resources/db/migration`, `data-test.sql`, `Z` timestamp | Align with Flyway & `Instant` (B20, B55) |
| A | `consumer/src/test/resources/data-test.sql` | Inserts test user `1` & channel `1` (`ON CONFLICT DO NOTHING`) | Seed test rows post-Flyway |
| D | `consumer/src/test/resources/schema-test.sql` | Deleted hand-written DDL | Replaced by Flyway migrations (B55) |
| M | `contract/src/main/java/com/discordclone/contract/MessageCreatedV1.java` | `LocalDateTime` → `Instant` | Zone-correct event time (B20) |
| M | `docs/BUGS.md` | Marked B12, B13, B20, B21, B23, B24, B35, B37 fixed | Track M3 closures |
| M | `docs/PLAN.md` | Ticked M3 tasks + status notes | Track completion |
| M | `frontend/src/components/chat/DirectMessage.tsx` | `useQuery` calling `POST /dms/${friendId}`; proper error/loading/redirect | Fix server-1 route & hangs (B13, B24) |
| M | `frontend/src/components/servers/InviteDialog.tsx` | Appended `&fresh=true` to `/invites/create` | Explicitly mint new invite (B37) |
| M | `src/main/java/com/discordclone/config/DataInitializer.java` | Opt-in property, BCrypt via `UserService`, idempotent checks, `@Slf4j` | Fix broken/unsafe seeder (B35) |
| M | `src/main/java/com/discordclone/controller/ChannelController.java` | Removed `POST /dm/{userId}` | Moved to `DmController` (B13) |
| A | `src/main/java/com/discordclone/controller/DmController.java` | Added `POST /api/dms/{userId}` | Server-less DM creation (B13) |
| M | `src/main/java/com/discordclone/controller/InviteController.java` | Uses `app.frontend-url`, `fresh` param; returns frontend `/invite/{code}` | Shareable link & reuse control (B37) |
| M | `src/main/java/com/discordclone/controller/MessageController.java` | Replaced `Pageable`/`Page` with `before`/`limit` → `MessagePage` | Cursor pagination |
| M | `src/main/java/com/discordclone/controller/UserStatusController.java` | Swapped unused `LocalDateTime` import for `Instant` | Cleanup (B20) |
| M | `src/main/java/com/discordclone/dto/MessageDTO.java` | `timestamp`/`editedAt` → `Instant` | Zone-correct time (B20) |
| A | `src/main/java/com/discordclone/dto/MessagePage.java` | Record `(List<MessageResp> content, boolean hasMore)` | Cursor pagination response |
| M | `src/main/java/com/discordclone/dto/MessageResp.java` | `timestamp` → `Instant` | Zone-correct time (B20) |
| M | `src/main/java/com/discordclone/model/Channel.java` | `@Getter`/`@Setter` + ID `equals`/`hashCode` | Remove Lombok `@Data` on entity |
| A | `src/main/java/com/discordclone/model/ChannelMember.java` | Composite-key entity for `channel_members` | Explicit DM participants (B12, B13) |
| D | `src/main/java/com/discordclone/model/DmChannel.java` | Deleted unused entity | Replaced by `channel_members` (B13) |
| M | `src/main/java/com/discordclone/model/Friendship.java` | `Instant` + ID `equals`/`hashCode` | Zone-correct time & safe equality (B20) |
| M | `src/main/java/com/discordclone/model/Invite.java` | `Instant` + `code` `equals`/`hashCode` | Zone-correct time & safe equality (B20) |
| M | `src/main/java/com/discordclone/model/Member.java` | `Instant` + ID `equals`/`hashCode` | Zone-correct time & safe equality (B20) |
| M | `src/main/java/com/discordclone/model/MemberDTO.java` | `joinedAt` → `Instant` | Zone-correct time (B20) |
| M | `src/main/java/com/discordclone/model/Message.java` | `Instant`, removed dup annotations, ID `equals`/`hashCode` | Zone-correct time & safe equality (B20) |
| M | `src/main/java/com/discordclone/model/Server.java` | `@Getter`/`@Setter` + ID `equals`/`hashCode` | Remove Lombok `@Data` on entity |
| M | `src/main/java/com/discordclone/model/User.java` | `@Getter`/`@Setter` + ID `equals`/`hashCode` | Remove Lombok `@Data` on entity |
| M | `src/main/java/com/discordclone/model/UserStatusEntity.java` | `Instant` + ID `equals`/`hashCode` | Zone-correct time & safe equality (B20) |
| M | `src/main/java/com/discordclone/payload/FriendshipDTO.java` | `lastInteraction`/`createdAt` → `Instant` | Zone-correct time (B20) |
| M | `src/main/java/com/discordclone/payload/MessageResponse.java` | `timestamp` → `Instant` | Zone-correct time (B20) |
| M | `src/main/java/com/discordclone/payload/StatusResponse.java` | Swapped unused `LocalDateTime` import for `Instant` | Cleanup (B20) |
| A | `src/main/java/com/discordclone/repository/ChannelMemberRepository.java` | `findUserIds(channelId)` | Query DM participants (B12, B13) |
| D | `src/main/java/com/discordclone/repository/DmChannelRepository.java` | Deleted unused repository | Replaced by `ChannelMemberRepository` (B13) |
| M | `src/main/java/com/discordclone/repository/FriendshipRepository.java` | `JOIN FETCH` & `@EntityGraph` for `sender`/`receiver` | Remove N+1 queries |
| M | `src/main/java/com/discordclone/repository/InviteRepository.java` | Atomic `claimUse` + `findReusable` JPQL | Prevent over-claiming & reuse invites (B37) |
| M | `src/main/java/com/discordclone/repository/MessageRepository.java` | `findLatest`/`findOlderThan` (`JOIN FETCH`, `Limit`, `(ts, id)`) | Cursor paging matching index |
| M | `src/main/java/com/discordclone/repository/ServerRepository.java` | Added `findByName(String)` | Idempotent seeder lookup (B35) |
| M | `src/main/java/com/discordclone/security/PermissionService.java` | DM access checks `channelMemberRepository.existsById` | DB-backed DM authz (B12) |
| M | `src/main/java/com/discordclone/service/ChannelService.java` | `TransactionTemplate` + `ChannelMemberRepository`, no server 1; removed DM filters | Decouple DMs & retry race (B13) |
| M | `src/main/java/com/discordclone/service/DmKey.java` | Kept only `of(long, long)`; removed `parse`/`includes`/`otherThan` | Uniqueness key only (B12, B13) |
| M | `src/main/java/com/discordclone/service/InviteService.java` | `Instant`, `fresh` reuse check, atomic `claimUse` | Fix race & over-creation (B20, B37) |
| M | `src/main/java/com/discordclone/service/MessageService.java` | Micro-truncated `Instant`, cursor paging, `resolveDmRecipient` via `channel_members` | Cursor accuracy & DB DM routing (B12, B20) |
| M | `src/main/java/com/discordclone/service/ServerService.java` | `LocalDateTime.now()` → `Instant.now()` | Zone-correct time (B20) |
| M | `src/main/java/com/discordclone/service/impl/FriendshipServiceImpl.java` | `Instant.now()`; `blockUser` mutates existing row in place | Respect `uq_friendship_pair` (B20) |
| M | `src/main/java/com/discordclone/service/impl/UserStatusServiceImpl.java` | `LocalDateTime.now()` → `Instant.now()` | Zone-correct time (B20) |
| M | `src/main/resources/application.properties` | `ddl-auto=validate`, `jdbc.time_zone=UTC`, Flyway baseline, `app.frontend-url`, `app.seed.*` | Wire Flyway, UTC, invites, seeder |
| A | `src/main/resources/db/migration/V1__baseline.sql` | Pre-migration schema snapshot (9 tables, 6 seqs) | Flyway baseline |
| A | `src/main/resources/db/migration/V2__indexes_and_constraints.sql` | Indexes, friendship dedupe, `uq_friendship_pair` | Perf & data integrity |
| A | `src/main/resources/db/migration/V3__timestamps_with_time_zone.sql` | Converts 7 columns to `timestamptz(6)` as UTC | Zone-correct storage (B20) |
| A | `src/main/resources/db/migration/V4__dm_participants.sql` | Creates/backfills `channel_members`, nulls DM `server_id`, drops `dm_channels` | Decouple DMs from server 1 (B12, B13) |
| A | `src/main/resources/db/migration/V5__server_deletion_cascades.sql` | 4 `ON DELETE CASCADE` FKs | Safe server delete keeping DMs (B23) |
| M | `src/test/java/com/discordclone/integration/AuthorizationMatrixTest.java` | Updated DM URL to `/api/dms/{outsider}` | Match `DmController` (B13) |
| A | `src/test/java/com/discordclone/integration/DataModelTest.java` | 8 PG integration tests (dedupe, block flip, cascade, concurrent DM/invite, cursor, delete) | Verify M3 invariants under concurrency |
| A | `src/test/java/com/discordclone/integration/LegacyMigrationTest.java` | Seeds `V1` legacy DB and migrates via Flyway | Prove safe upgrade path |
| M | `src/test/java/com/discordclone/service/ChannelServiceTest.java` | Removed obsolete DM-filter tests | DMs no longer sit under servers |
| M | `src/test/java/com/discordclone/service/InviteServiceTest.java` | Updated for `Instant`, `fresh=false`, `claimUse` | Match refactored service |
| M | `src/test/java/com/discordclone/service/MessageServiceTest.java` | Added `channelMemberRepository`, `Instant`, `MessagePage` | Match refactored service |
| M | `src/test/java/com/discordclone/service/ServerServiceTest.java` | `joinedAt` → `Instant.now()` | Match entity type |

### Deletions & Removals
- Deleted files: `consumer/src/test/resources/schema-test.sql`, `DmChannel.java`, `DmChannelRepository.java`.
- Removed `POST /api/channels/{serverId}/dm/{userId}`, `DmKey.parse/includes/otherThan`, `mysql-connector-j`, `dm_channels` table, duplicate `friendships` rows, `Page`/`Pageable` message repo methods, Lombok `@Data` on all 8 entities, hardcoded server ID `1`, and `ChannelServiceTest.getServerChannels_{HidesDirectMessageChannels,Success}`.

### Verification & Caveats
- Added `DataModelTest` (8 concurrency/schema tests) and `LegacyMigrationTest` (V1→V5 upgrade test).
- `B21` is marked Fixed and verified by `DataModelTest.anAuthorCanDeleteAMessage()`, though no production delete code changed in `71efe02`.
- `V3` assumes legacy naive timestamps were UTC. Frontend `/invite/{code}` landing page is deferred to M9. `DataInitializer` kept unused `MemberRepository members` param.

---

## M4 — API Contract, Validation, and Error Model

- **Commit:** `607882a` (2026-11-26) — `feat(m4): problem responses, validation, after-commit broadcasts and a generated client` (105 files, +4,487 / −2,358)
- **IDs:** Fixes **B22, B28, B29, B40, B42, B44–B46, B48, B59, B60**.

### Goal & Why
Standardize HTTP and STOMP errors (RFC 7807 `ProblemDetail` + `/user/queue/errors`), validate and normalize inputs, broadcast WebSocket events only after database commits, fix broken/stale endpoints and duplicate beans, bound `@Async` execution, and replace fragile hand-written axios calls with a generated, strictly type-checked `openapi-fetch` client.

### Key Changes & Additions
- **`ProblemDetail` error model (`B29`, `B60`):** Added `ApiException` hierarchy (`NotFoundException`, `ForbiddenException`, `ValidationException`, updated `ConflictException`/`ResourceNotFoundException`); deleted `ChannelAccessDeniedException`, `DuplicateResourceException`, `ErrorResponse`. Rewrote `GlobalExceptionHandler extends ResponseEntityExceptionHandler` (maps unknown URLs → `404`, bad method → `405`, generic `409`/`500` without leaking internals, validation → `400` + `fieldErrors`).
- **STOMP errors (`B44`):** Added `ErrorMessage(status, message)`. `WebSocketExceptionHandler` sends `ApiException`/`MethodArgumentNotValidException`/generic `500` frames to `/queue/errors` (`broadcast = false`). `KafkaMessageEventPublisher` emits `ErrorMessage(503, ...)`.
- **Bean Validation & case-insensitive names (`B45`):** Validated `LoginRequest`, `MessageRequest`, `RegistrationRequest` (`\S+`, `.strip()` setters), `ServerPayload`, `UpdateRoleRequest`. Bound `JwtProperties` via `@ConfigurationPropertiesScan`. Added case-insensitive `UserRepository.findByName` (exact-match fallback for legacy collisions) + `V7__case_insensitive_names.sql` (conditional unique lower-case indexes).
- **After-commit broadcasts (`B28`):** Added `ChatBroadcast` record + `ChatBroadcaster` (`@TransactionalEventListener(AFTER_COMMIT, fallbackExecution=true)`); migrated `LocalMessageEventPublisher` (also deduping self-DMs), `MessageService`, and `WebSocketPublisher`.
- **Role route (`B22`), single `UserService` (`B48`), `@Async` (`B42`, `B59`):**
  - Renamed `PUT /api/servers/{serverId}/roles/{roleId}` → `PUT /api/servers/{serverId}/members/{userId}/role` (`UpdateRoleRequest`), blocking `OWNER` assignment/changes.
  - Deleted duplicate `UserServiceImpl` (`B48`).
  - Bounded `AsyncConfig` executor (`4/4`, queue `1000`, `CallerRunsPolicy`, `B59`); extracted `LastSeenRecorder` bean to fix self-invocation (`B42`).
- **Stale removals (`B46`):** Deleted `GET /`, `GET /api`, `Server.type` (`ServerType` enum + `V6__drop_server_type.sql`), unused `dto/MessageDTO`, duplicate `dto/UserDTO`, `ChatArea copy.tsx`, `services/StatusProvider.tsx`, and axios `services/api.ts`.
- **OpenAPI contract & strict TS client (`B40`):** Added `springdoc-openapi-starter-webmvc-api:2.3.0`, `OpenApiConfig` (clears `servers`, marks response properties required), `OpenApiContractTest` (`-PupdateOpenApi`). Replaced `axios` with `openapi-fetch@^0.13.8` + `openapi-typescript@^7.13.0`; `npm run build` now runs `generate:api && tsc --noEmit -p tsconfig.app.json && vite build` (no `|| true`). Fixed channel/server/message/friend routes and emptied `eslint-suppressions.json`.

### File-by-File Changes (all 105 files; 4 bulk/generated grouped)

| Status | File | What Changed | Why |
|---|---|---|---|
| M | `CLAUDE.md` | Updated frontend build, API conventions; dropped resolved gotchas | Align docs with M4 |
| M | `build.gradle` | Added `springdoc-openapi-starter-webmvc-api:2.3.0` + `-PupdateOpenApi` hook | Serve OpenAPI & regenerate contract |
| M | `docs/BUGS.md` | Marked B22, B28, B29, B40, B42, B44–B46, B48, B59, B60 fixed | Track closures |
| M | `docs/PLAN.md` | Ticked M4 items (noted M5/M6 config bindings deferred) | Track milestone status |
| M/A | **Bulk/generated (4 files):** `frontend/package-lock.json` (`529 ±`), `frontend/openapi.json` (`+1557`), `frontend/src/api/schema.d.ts` (`+1635`), `frontend/eslint-suppressions.json` (`−95`) | Lockfile (`openapi-fetch`/`openapi-typescript`, dropped `axios`), committed OpenAPI spec, generated TS types, emptied lint baseline | Contract-first client & zero lint suppressions |
| M | `frontend/eslint.config.js` | Ignored `src/api/schema.d.ts` | Skip linting generated types |
| M | `frontend/package.json` | Replaced `axios` with `openapi-fetch`/`openapi-typescript`; strict `build` script | Generated client & fail-on-TS-error (B40) |
| A | `frontend/src/api/client.ts` | `openapi-fetch` client, `ApiError`, Bearer middleware, `unwrap` | Single typed API entry point |
| A | `frontend/src/api/session.ts` | `session.token()` and `session.expire()` | Centralize token access / 401 redirect |
| D | `frontend/src/components/chat/ChatArea copy.tsx` | Deleted backup copy | Dead file cleanup |
| M | `frontend/src/components/chat/ChatArea.tsx` | Removed `receiver` prop | Server derives DM recipient |
| M | `frontend/src/components/chat/DirectMessage.tsx` | Switched to `openapi-fetch` `POST /api/dms/{userId}`; dropped `receiver` | Typed client (B40) |
| M | `frontend/src/components/chat/MessageInput.tsx` | Dropped `receiver`, `dm` from `MessageRequest` | Slim STOMP payload |
| M | `frontend/src/components/friends/DirectMessageList.tsx` | Removed unused imports | Strict TS/ESLint |
| M | `frontend/src/components/layout/HomeView.tsx` | Removed unused imports/vars | Strict TS/ESLint |
| M | `frontend/src/components/layout/MainLayout.tsx` | Removed unused imports/vars | Strict TS/ESLint |
| M | `frontend/src/components/servers/CreateChannelModel.tsx` | Used `ChannelPayload`, dropped `type` field & unused imports | Match generated schema |
| M | `frontend/src/components/servers/CreateServerModel.tsx` | Used `ServerPayload`, dropped `type` field & `ServerType` | Match dropped `Server.type` (B46) |
| M | `frontend/src/components/servers/InviteDialog.tsx` | Switched `/invites/create` to `openapi-fetch` | Typed client (B40) |
| M | `frontend/src/components/servers/ServerList.tsx` | Removed unused imports/vars | Strict TS/ESLint |
| M | `frontend/src/components/servers/ServerView.tsx` | Removed unused icon imports | Strict TS/ESLint |
| M | `frontend/src/components/user/UserProfile.tsx` | Removed unused icon imports | Strict TS/ESLint |
| M | `frontend/src/hooks/useChannels.ts` | Passed `serverId` to `deleteChannel` | Fix wrong route (B40) |
| M | `frontend/src/hooks/useServers.ts` | Replaced `leaveServer` with `removeMember(serverId, selfId)` | Drop nonexistent `/leave` route (B40) |
| M | `frontend/src/providers/AuthProvider.tsx` | Removed unused `React` import | Strict TS/ESLint |
| M | `frontend/src/providers/FriendStatusProvider.tsx` | Switched `/users/friends/status` to `openapi-fetch` | Typed client (B40) |
| M | `frontend/src/providers/PresenceProvider.tsx` | Switched status APIs to `openapi-fetch`; dropped logs | Typed client (B40) |
| M | `frontend/src/providers/WebSocketProvider.tsx` | Removed unused `last` var | Strict TS/ESLint |
| D | `frontend/src/services/StatusProvider.tsx` | Deleted dead 308-line legacy provider | Dead file cleanup |
| D | `frontend/src/services/api.ts` | Deleted axios client with broken `/api/refresh-token` | Replaced by `src/api/client.ts` (B40) |
| M | `frontend/src/services/auth.service.ts` | Rewrote on `openapi-fetch` with unified `remember()` | Remove axios (B40) |
| M | `frontend/src/services/channel.service.ts` | Fixed `update`/`delete` to `/api/channels/{serverId}/{channelId}` | Fix wrong channel routes (B40) |
| M | `frontend/src/services/friend.service.ts` | Rewrote on `openapi-fetch`; dropped unused method; `{targetId}` param | Typed client (B40) |
| M | `frontend/src/services/message.service.ts` | Kept `getChannelMessages` only; dropped broken/unused helpers | Remove dead routes (B40) |
| M | `frontend/src/services/server.service.ts` | Rewrote on `openapi-fetch`; dropped nonexistent `join`/`leave` | Remove nonexistent routes (B40) |
| M | `frontend/src/services/user.service.ts` | Rewrote `searchUsers` on `openapi-fetch`; removed dead fields | Typed client (B40) |
| M | `frontend/src/types/auth.ts` | Replaced manual types with `Schemas[...]` aliases | OpenAPI-derived types |
| M | `frontend/src/types/friend.ts` | Replaced manual types with `Schemas[...]` aliases | OpenAPI-derived types |
| M | `frontend/src/types/message.ts` | Derived author from `Schemas["Author"]`; slim `MessageRequest` | Align with backend DTO |
| M | `frontend/src/types/server.ts` | `Schemas[...]` aliases; `ChannelType` `{TEXT, ANNOUNCEMENT, DM}`; dropped `ServerType` | Match backend enums (B46) |
| M | `frontend/src/websocket/message.socket.ts` | Wrapped `channelId` in `String(...)` | Strict TS compatibility |
| M | `src/main/java/com/discordclone/DiscordCloneApplication.java` | Added `@ConfigurationPropertiesScan` | Discover `JwtProperties` |
| M | `src/main/java/com/discordclone/config/AsyncConfig.java` | Bounded `ThreadPoolTaskExecutor` (4/4, q=1000, `CallerRunsPolicy`) + handler | Stop thread-per-call `@Async` (B59) |
| A | `src/main/java/com/discordclone/config/OpenApiConfig.java` | Cleared `servers`; marked non-request response fields required | Clean host-independent contract |
| M | `src/main/java/com/discordclone/controller/AuthController.java` | Typed `JwtAuthResponse`, `@Valid` login, canonical username, `ValidationException` | Accurate OpenAPI & validation (B29, B45) |
| M | `src/main/java/com/discordclone/controller/FriendController.java` | Typed 4 endpoints as `ResponseEntity<Void>` | Accurate OpenAPI types |
| M | `src/main/java/com/discordclone/controller/HomeController.java` | Deleted `GET /` and `/api`; simplified `/health` | Remove stale routes (B46) |
| M | `src/main/java/com/discordclone/controller/MessageController.java` | Added `@Valid` on `@Payload MessageRequest` | Validate STOMP messages (B45) |
| M | `src/main/java/com/discordclone/controller/ServerController.java` | `@Valid` on `createServer`; fixed role route → `/{serverId}/members/{userId}/role` | Fix B22 & validate (B45) |
| M | `src/main/java/com/discordclone/controller/UserStatusController.java` | Typed responses; safe `UserStatus` parse → 400 `ValidationException` | Accurate OpenAPI & status (B29, B45) |
| D | `src/main/java/com/discordclone/dto/MessageDTO.java` | Deleted unused DTO | Dead code cleanup |
| D | `src/main/java/com/discordclone/dto/UserDTO.java` | Deleted duplicate DTO | Keep single `payload/UserDTO` |
| A | `src/main/java/com/discordclone/exception/ApiException.java` | Base exception carrying `HttpStatus` | Unified HTTP/STOMP error model (B29, B44) |
| D | `src/main/java/com/discordclone/exception/ChannelAccessDeniedException.java` | Deleted | Replaced by `ForbiddenException` (B29) |
| M | `src/main/java/com/discordclone/exception/ConflictException.java` | Extended `ApiException(CONFLICT)` | Unified hierarchy (B29) |
| D | `src/main/java/com/discordclone/exception/DuplicateResourceException.java` | Deleted | Replaced by `ConflictException` (B29) |
| A | `src/main/java/com/discordclone/exception/ErrorMessage.java` | Record `(int status, String message)` | Typed `/queue/errors` payload (B44) |
| D | `src/main/java/com/discordclone/exception/ErrorResponse.java` | Deleted | Replaced by `ProblemDetail` (B29) |
| A | `src/main/java/com/discordclone/exception/ForbiddenException.java` | `ApiException` subclass (403) | Unified hierarchy (B29) |
| M | `src/main/java/com/discordclone/exception/GlobalExceptionHandler.java` | Extends `ResponseEntityExceptionHandler`; `ProblemDetail` + `fieldErrors`; safe generic 409/500 | Fix B29 & unknown URL 500→404 (B60) |
| A | `src/main/java/com/discordclone/exception/NotFoundException.java` | `ApiException` subclass (404) | Unified hierarchy (B29) |
| M | `src/main/java/com/discordclone/exception/ResourceNotFoundException.java` | Extended `NotFoundException`; trimmed unused getters | Unified hierarchy (B29) |
| A | `src/main/java/com/discordclone/exception/ValidationException.java` | `ApiException` subclass (400) | Unified hierarchy (B29) |
| M | `src/main/java/com/discordclone/exception/WebSocketExceptionHandler.java` | Returns `ErrorMessage` (`broadcast=false`) for API/validation/generic errors | Deliver STOMP errors safely (B44) |
| M | `src/main/java/com/discordclone/model/ChannelDTO.java` | Removed `messages` field | Drop ref to deleted `dto.MessageDTO` |
| M | `src/main/java/com/discordclone/model/Server.java` | Removed `type` field | Drop unused `Server.type` (B46) |
| D | `src/main/java/com/discordclone/model/ServerType.java` | Deleted enum | Drop unused `Server.type` (B46) |
| M | `src/main/java/com/discordclone/payload/LoginRequest.java` | `@NotBlank` on username/password | Validation (B45) |
| M | `src/main/java/com/discordclone/payload/MessageRequest.java` | `@NotBlank @Size(max=4000)`, `@NotNull channelId` | Validation (B45) |
| M | `src/main/java/com/discordclone/payload/RegistrationRequest.java` | `@Pattern("\\S+")`, `.strip()` setters, `@NoArgsConstructor` | Normalize & validate (B45) |
| M | `src/main/java/com/discordclone/payload/ServerPayload.java` | `@NotBlank @Size` on name/description; dropped `type` | Validation (B45) & B46 |
| A | `src/main/java/com/discordclone/payload/UpdateRoleRequest.java` | Record `(@NotNull Role role)` | Validated body for role route (B22, B45) |
| M | `src/main/java/com/discordclone/repository/UserRepository.java` | Case-insensitive queries + `default findByName` (exact fallback) | Case-insensitive uniqueness/lookup (B45) |
| M | `src/main/java/com/discordclone/security/CustomUserDetailsService.java` | Uses `findByName` | Case-insensitive login (B45) |
| A | `src/main/java/com/discordclone/security/JwtProperties.java` | Validated `@ConfigurationProperties("app.jwt")` record | Typed JWT settings |
| M | `src/main/java/com/discordclone/security/JwtService.java` | Switched `@Value` → `JwtProperties`, UTF-8, `Duration` | Consume typed settings |
| M | `src/main/java/com/discordclone/security/SecurityConfig.java` | Removed `"/"`, added `"/v3/api-docs/**"` `permitAll` | Match removed root (B46) & expose OpenAPI (B40) |
| A | `src/main/java/com/discordclone/service/ChatBroadcast.java` | Record `(username, destination, payload)` + factories | After-commit WS event (B28) |
| A | `src/main/java/com/discordclone/service/ChatBroadcaster.java` | `@TransactionalEventListener(AFTER_COMMIT, fallbackExecution=true)` | Suppress broadcasts on rollback (B28) |
| M | `src/main/java/com/discordclone/service/InviteService.java` | Replaced `RuntimeException`s with `ApiException` subclasses | Proper HTTP statuses (B29) |
| M | `src/main/java/com/discordclone/service/KafkaMessageEventPublisher.java` | Pushes `ErrorMessage(503, ...)` on failure | Match typed error payload (B44) |
| A | `src/main/java/com/discordclone/service/LastSeenRecorder.java` | Separate `@Component` with `@Async void record(Long)` | Fix self-invocation bypass (B42) |
| M | `src/main/java/com/discordclone/service/LocalMessageEventPublisher.java` | Publishes `ChatBroadcast`; avoids duplicate self-DM | After-commit delivery (B28) |
| M | `src/main/java/com/discordclone/service/MessageService.java` | `ForbiddenException`; `ChatBroadcast` for edit/delete | Proper 403 (B29) & after-commit (B28) |
| M | `src/main/java/com/discordclone/service/ServerService.java` | `ApiException`s; `updateRole` blocks `OWNER`; dropped `type`/`println` | Fix B22, B29, B46 |
| M | `src/main/java/com/discordclone/service/UserService.java` | Stripped/case-insensitive checks; `Conflict`/`ResourceNotFound` | Single bean (B48), B29, B45 |
| M | `src/main/java/com/discordclone/service/UserStatusService.java` | Removed `persistLastSeen` | Moved to `LastSeenRecorder` (B42) |
| M | `src/main/java/com/discordclone/service/impl/FriendshipServiceImpl.java` | Removed unused `SimpMessagingTemplate`; used `findByName` | Cleanup & case-insensitive lookup (B45) |
| D | `src/main/java/com/discordclone/service/impl/UserServiceImpl.java` | Deleted redundant `@Service` subclass | Fix dual `UserService` beans (B48) |
| M | `src/main/java/com/discordclone/service/impl/UserStatusServiceImpl.java` | Delegates to `LastSeenRecorder.record` | Fix `@Async` bypass (B42) |
| M | `src/main/java/com/discordclone/websocket/listener/WebSocketEventListener.java` | Delegates disconnect last-seen to `LastSeenRecorder.record` | Use extracted `@Async` bean (B42) |
| M | `src/main/java/com/discordclone/websocket/publisher/WebSocketPublisher.java` | Publishes `ChatBroadcast` via `ApplicationEventPublisher` | After-commit delivery (B28) |
| M | `src/main/resources/application.properties` | `24h`/`7d` durations; removed unused `app.jwt.header`/`prefix` | Match `JwtProperties` |
| A | `src/main/resources/db/migration/V6__drop_server_type.sql` | `ALTER TABLE servers DROP COLUMN type;` | Remove unused column (B46) |
| A | `src/main/resources/db/migration/V7__case_insensitive_names.sql` | Conditional unique lower-case indexes on `username`/`email` | Enforce B45 without crashing on collisions |
| A | `src/test/java/com/discordclone/integration/ApiContractTest.java` | 17 error checks, case-insensitive auth, role update, `%00` leak, rollback test | Regression coverage for B22, B28, B29, B45, B60 |
| M | `src/test/java/com/discordclone/integration/AuthorizationMatrixTest.java` | Added `PUT /servers/{server}/members/{bystander}/role` | Cover fixed role route (B22) |
| A | `src/test/java/com/discordclone/integration/OpenApiContractTest.java` | Verifies sorted `/v3/api-docs` matches `frontend/openapi.json` | Prevent contract drift (B40) |
| M | `src/test/java/com/discordclone/integration/StompSecurityTest.java` | Connect wait `5s → 15s` | Reduce flakiness |
| M | `src/test/java/com/discordclone/service/MessageServiceTest.java` | Updated for `ForbiddenException` & `ChatBroadcast` | Match M4 API |
| M | `src/test/java/com/discordclone/service/UserServiceTest.java` | Updated repo mocks to case-insensitive / `findByName` | Match M4 API |
| M | `src/test/java/com/discordclone/service/UserStatusServiceTest.java` | Added `@Mock LastSeenRecorder` | Match M4 ctor |

### Deletions & Removals
- Deleted 10 files: `ChatArea copy.tsx`, `StatusProvider.tsx`, `services/api.ts`, `dto/MessageDTO.java`, `dto/UserDTO.java`, `ChannelAccessDeniedException.java`, `DuplicateResourceException.java`, `ErrorResponse.java`, `ServerType.java`, `UserServiceImpl.java`.
- Removed `axios`, `GET /`, `GET /api`, `PUT /api/servers/{id}/roles/{roleId}`, `Server.type`/`ServerPayload.type`, `ChannelDTO.messages`, `app.jwt.header`/`prefix`, `ChannelType.VOICE` (→ `ANNOUNCEMENT`), nonexistent server/message client methods, and all 95 ESLint suppressions.

### Verification & Caveats
- Added `ApiContractTest` (including rollback suppression of `ChatBroadcast`) and `OpenApiContractTest`.
- Automatic token refresh wasn't restored until M5 (`src/api/client.ts` redirected on 401 here). `V7` warns and skips index creation if legacy case-colliding rows exist. `OpenApiConfig` marks properties required unless schema name ends in `Request`/`Payload`. `AuthController.refreshToken` lacked `@Valid` (replaced in M5). `CLAUDE.md` still briefly referenced deleted `dto/UserDTO` until later commits.

---

## M5 — Sessions, Refresh Rotation, and Bounded Sockets

- **Commit:** `e6a1dcc` (2026-11-26) — `feat(m5): refresh that works, revocable logins and bounded sockets` (43 files, +1,095 / −592)
- **IDs:** Fixes **B16, B17, B34, S4, S7**; partial **B33** (`beforeConnect` refresh).

### Goal & Why
Fix token refresh end to end, stop token-type confusion, support server-side login revocation with refresh-token rotation and reuse detection, close WebSockets when tokens expire or logins end, add Redis token-bucket rate limits, unify CORS/WebSocket origins, enable HSTS behind TLS proxies, and wipe cached user data on sign-out.

### Key Changes & Additions
- **Typed tokens & 15m in-memory access token (`B16`, `B17`):** Added `TokenType` (`ACCESS`, `REFRESH`) and `TokenClaims(userId, sessionId, expiresAt)`. `JwtService` embeds `typ`, `sid`, `jti` and verifies exact `TokenType`; `JwtAuthenticationFilter` accepts only `ACCESS`. Reduced `app.jwt.expiration` `24h → 15m`. Frontend `session.ts` stores `accessToken` in memory only, deletes legacy `localStorage` keys on load, uses `jwt-decode` (30s leeway), and deduplicates refreshes with an in-flight promise + `navigator.locks`. `client.ts` retries once on `401` via `authorizedFetch` (`credentials: "include"`).
- **Rotating HttpOnly refresh cookie & CSRF (`B16`, `B17`):** Added Redis-backed `LoginSessions` (`auth:session:{sid}` storing SHA-256 hash) with atomic Lua `ROTATE` script (on mismatch: revokes entire login + closes sockets). `AuthController` returns refresh token solely via `Set-Cookie` (`HttpOnly; Secure; SameSite=Strict; Path=/api/auth/refresh`), requires `X-CSRF-Protection` on `POST` and new `DELETE /api/auth/refresh` (logout → `204`). Deleted `RefreshTokenRequest` and `JwtAuthResponse.refreshToken`.
- **Bounded WebSocket lifetime (`S4`, `B33` partial):** Added `StompSessionRegistry` (daemon scheduler closes sockets with `POLICY_VIOLATION` at `expiresAt` or on `closeLogin`). `WebSocketAuthInterceptor` checks `loginSessions.isActive` on `CONNECT` and refuses frames after expiry (skipping `DISCONNECT`). `WebSocketProvider.tsx` refreshes token in `beforeConnect`.
- **Redis rate limiting:** Added `RateLimiter`, `RateLimitProperties`, and `TooManyRequestsException` (429) using a Redis Lua token bucket (fails open on Redis outage). Defaults: `LOGIN` `10/1m`, `LOGIN_ADDRESS` `50/1m`, `REGISTER` `5/1m`, `REFRESH` `30/1m`, `INVITE_JOIN` `10/1m`, `CHAT` `10/2s`.
- **Unified CORS, HSTS (`S7`), & logout cleanup (`B34`):** Added validated `CorsProperties` shared by `SecurityConfig` and `WebSocketConfig` (dropping `/h2-console/**` and `*` origin pattern). Set `server.forward-headers-strategy=native` for HSTS (`S7`). `AuthProvider` clears React Query + Redux `resetMessages()` on user change and syncs sign-out across tabs via `storage` event (`B34`). *(No Flyway migration — sessions and rate limits live in Redis.)*

### File-by-File Changes (all 43 files; 3 bulk/generated grouped)

| Status | File | What Changed | Why |
|---|---|---|---|
| M | `.env.example` | Added commented `ALLOWED_ORIGINS` and `COOKIE_SAME_SITE=Strict` | Document deployment env vars |
| M | `CLAUDE.md` | Updated auth, JWT, session, rate-limit, and WS notes | Align docs with M5 |
| M | `docs/BUGS.md` | Marked B16, B17, B34 fixed; B33 reconnect fixed / heartbeats open | Track closures |
| M | `docs/PLAN.md` | Ticked M5 items; updated cross-site cookie owner action | Record completion & trade-offs |
| M | `docs/SECURITY.md` | Marked S4, S7 fixed | Track security closures |
| M | **Bulk/generated (3 files):** `frontend/eslint-suppressions.json` (`−5`), `frontend/openapi.json` (`32 ±`), `frontend/src/api/schema.d.ts` (`30 ±`) | Cleaned suppressions; regenerated OpenAPI/TS for cookie refresh & `DELETE /api/auth/refresh` | Generated contract & lint baseline |
| M | `frontend/src/api/client.ts` | `authorizedFetch` with `credentials: "include"` + single `401` refresh retry | Automatic token refresh (B16) |
| M | `frontend/src/api/session.ts` | In-memory token, legacy cleanup, CSRF header, `navigator.locks`, `logout()` | Secure rotation & cross-tab safety (B16) |
| M | `frontend/src/components/layout/MainLayout.tsx` | Switched to `userService.getCurrentUser()` | `AuthService.getCurrentUser` removed |
| M | `frontend/src/components/user/UserProfile.tsx` | Calls `useAuth().logout()` + `navigate("/login")` | Revoke session & clear cache (B16, B34) |
| M | `frontend/src/providers/AuthProvider.tsx` | Slimmed 273 → ~95 lines; restores via cookie; clears caches & syncs tabs | Session restoration & cleanup (B16, B34) |
| M | `frontend/src/providers/WebSocketProvider.tsx` | Keyed on `[isLoggedIn]`; async `beforeConnect` fresh token | Fresh reconnect token (B33 partial) |
| M | `frontend/src/services/auth.service.ts` | Slimmed to `login`/`register` delegating to `session.start` | Single token owner |
| M | `frontend/src/services/user.service.ts` | Reads `session.user()` instead of `localStorage` | Single session source |
| M | `frontend/src/store/messages/messages.slice.ts` | Added `resetMessages()` action | Clear messages on logout (B34) |
| M | `frontend/src/types/auth.ts` | Removed `RefreshTokenRequest` alias | Refresh uses cookie, not JSON body |
| M | `src/main/java/com/discordclone/config/WebSocketConfig.java` | Uses `CorsProperties`; registers `StompSessionRegistry::track` | Unified origins & socket tracking (S4) |
| M | `src/main/java/com/discordclone/controller/AuthController.java` | Cookie refresh, `X-CSRF-Protection`, `DELETE /api/auth/refresh`, rate limits | Fix B16, B17, CSRF, revocation |
| M | `src/main/java/com/discordclone/controller/InviteController.java` | Added `Action.INVITE_JOIN` rate limit | Abuse protection |
| M | `src/main/java/com/discordclone/controller/MessageController.java` | Added `Action.CHAT` rate limit | Abuse protection |
| A | `src/main/java/com/discordclone/exception/TooManyRequestsException.java` | `ApiException` returning HTTP `429` | Rate-limiter rejection status |
| M | `src/main/java/com/discordclone/payload/JwtAuthResponse.java` | Dropped `refreshToken` field | Cookie-only refresh token |
| D | `src/main/java/com/discordclone/payload/RefreshTokenRequest.java` | Deleted DTO | Refresh reads HttpOnly cookie |
| A | `src/main/java/com/discordclone/security/CookieProperties.java` | `@ConfigurationProperties("app.auth.cookie")` (`secure`, `sameSite`) | Configurable cookie flags |
| A | `src/main/java/com/discordclone/security/CorsProperties.java` | Validated `@ConfigurationProperties("app.cors")` (`@NotEmpty allowedOrigins`) | Shared HTTP/WS origin allowlist |
| M | `src/main/java/com/discordclone/security/JwtAuthenticationFilter.java` | Verifies `TokenType.ACCESS` only; dropped unused `CustomUserDetailsService` | Prevent refresh-as-access (B17) |
| M | `src/main/java/com/discordclone/security/JwtService.java` | `typ`, `sid`, `jti`; `issue`, `verify`, `authentication` | Typed, unique, login-bound JWTs (B17) |
| A | `src/main/java/com/discordclone/security/LoginSessions.java` | Redis sessions with atomic Lua rotation & reuse revocation | Revocable logins & theft detection |
| A | `src/main/java/com/discordclone/security/RateLimitProperties.java` | `@ConfigurationProperties("app.rate-limit")` | Externalized bucket settings |
| A | `src/main/java/com/discordclone/security/RateLimiter.java` | Redis Lua token bucket for 6 actions (fails open) | Cross-instance rate limits |
| M | `src/main/java/com/discordclone/security/SecurityConfig.java` | Uses `CorsProperties`; dropped `/h2-console/**` & `frameOptions` | Unified CORS & cleanup |
| A | `src/main/java/com/discordclone/security/StompSessionRegistry.java` | Tracks sockets; schedules close at expiry & on logout | Bound socket lifetime (S4) |
| A | `src/main/java/com/discordclone/security/TokenClaims.java` | Record `(userId, sessionId, expiresAt)` | Typed `verify()` return |
| A | `src/main/java/com/discordclone/security/TokenType.java` | Enum `ACCESS`, `REFRESH` | Enforce token purpose |
| M | `src/main/java/com/discordclone/security/WebSocketAuthInterceptor.java` | Checks `isActive` on `CONNECT`, binds socket, refuses post-expiry frames | Enforce token/login validity (S4) |
| M | `src/main/resources/application.properties` | `15m` access TTL, CORS, cookie, `forward-headers-strategy=native`, rate limits | Configure M5 & HSTS (S7) |
| M | `src/test/java/com/discordclone/architecture/ControllerBoundaryTest.java` | Restricted rule to `.and().arePublic()` | Allow private `AuthController.signedIn` helper |
| M | `src/test/java/com/discordclone/integration/IntegrationTest.java` | Disabled rate limits globally; opened logins via `loginSessions.open` | Keep existing tests green |
| A | `src/test/java/com/discordclone/integration/RateLimitTest.java` | Verifies `LOGIN` bucket across case/whitespace variants | Test rate limiting |
| A | `src/test/java/com/discordclone/integration/SessionTest.java` | Tests cookie flags, rotation/reuse, token type, CSRF, logout, HSTS | Verify B16, B17, S7 |
| A | `src/test/java/com/discordclone/integration/SocketLifetimeTest.java` | 6s token expiry close, selective logout close, refused reconnect | Verify S4 |

### Deletions & Removals
- Deleted `RefreshTokenRequest.java`; removed `JwtAuthResponse.refreshToken`, legacy `JwtService` methods, `/h2-console/**` rule, wildcard WS origins, `AuthService.{refreshToken,remember,logout,getCurrentUser}`, `AuthProvider.{jwt,decodeJWT}`, manual `localStorage` token storage, and `UserProfile` ad-hoc storage wipe.

### Verification & Caveats
- Added `SessionTest`, `SocketLifetimeTest`, and `RateLimitTest` (`LOGIN` action only; other 5 actions and CORS rejection lacked dedicated integration tests).
- HTTP access tokens remain valid until expiry (max 15m) after sign-out because `JwtAuthenticationFilter` does not check `loginSessions.isActive`. In M5, `StompSessionRegistry` was process-local (made cross-instance in M8 via `ClusterBus`). Rate limiter fails open on Redis errors. Cross-site Vercel+Render deployment requires `COOKIE_SAME_SITE=None` or proxying `/api`.

---

## M6 — Reliable, Scoped Real-Time and Client State

- **Commit:** `aa40718` (2026-11-26) — `feat(m6): reliable, scoped presence and one subscription per destination` (97 files, +2,572 / −2,400)
- **IDs:** Fixes **B14, B15, B18, B25–B27, B30–B33, B41, B43, B47, B49, B51**.

### Goal & Why
Replace broken Redis keyspace-notification presence (users stuck online, global broadcast, double `OFFLINE`, custom status overriding offline), scope channel/presence events to authorized users, standardize every frame on a versioned `WsEvent` envelope with broker heartbeats and limits, eliminate Redux + duplicate/leaking STOMP subscriptions on the frontend, add optimistic sends/scroll-back/error toasts/route boundaries, and add Vitest + two-browser Playwright E2E CI tests.

### Key Changes & Additions
- **Atomic sorted-set presence & sweeper (`B14`, `B25`, `B41`, `B43`, `B51`):**
  - Replaced `PresenceKeys`, `RedisKeyExpirationListenerConfig`, and `PresenceExpirationListener` with `PresenceStore` (`presence:{id}` hash + `presence:alive`, `presence:sessions:{id}`, `presence:leaving` sorted sets) and 3 atomic Lua scripts (`DISCONNECT`, `SWEEP`, `ANNOUNCE`).
  - `PresenceSweeper` polls every `PT1S`. `DISCONNECT` waits `8s` grace after the last socket closes (`B51`), canceling departure on reload/reconnect.
  - `PresenceState.resolve` checks liveness → custom status → activity (`B25`); injected UTC `Clock` + `PresenceProperties`. Rehydrates custom status from Postgres after Redis loss (`HSETNX loaded 1`).
- **Scoped presence & channel topics (`B15`, `B31`):**
  - `PresenceNotifier` pushes to `/user/queue/presence` for accepted friends + self using Redis-cached `FriendDirectory` (`10m` TTL, `" "` sentinel), invalidated `AFTER_COMMIT` via `FriendshipChanged`/`FriendshipChangeListener`.
  - `GET /api/users/{userId}/status` gated by `PermissionService.canSeePresence` (self, friend, or shared server).
  - Channel events moved to `/topic/servers/{serverId}/channels`, authorized in `StompSecurityConfig`. Retired `/topic/status`, `/topic/channels`, and `.../messages/delete`.
- **Heartbeats, limits & `WsEvent` envelope (`B33`, `B49`):**
  - Broker heartbeats `10s/10s`, transport limits (`64 KiB` msg, `512 KiB` buffer, `10s` send), inbound/outbound pools (`8/32`).
  - Converted `WsEvent` to `record WsEvent(type, version=1, payload)` with `DeletedMessage` and `PresenceChange`. `OpenApiConfig` exports `WsEventType` enum; `events.ts` enforces compile-time exhaustiveness.
- **Ref-counted STOMP client & React Query only (`B18`, `B26`, `B27`, `B30`, `B32`, `B47`):**
  - Added `src/realtime/` (`SubscriptionManager`, singleton `realtime.ts`, `useStompSubscription`, `RealtimeSession.tsx`, `ticker.worker.ts` 10s heartbeat, 15s unconditional activity report fixing `B26`).
  - Deleted Redux (`@reduxjs/toolkit`, `react-redux`, `src/store/**`) and 5 legacy providers. `useStatus.ts` and `useChannels.ts` write directly to React Query with `addById` dedup (`B27`, `B30`).
  - Added `features/messages/{cache,useMessages}.ts`: `useInfiniteQuery` scroll-back, `unconfirmed` map for pre-persist Kafka deliveries, client `nonce` optimistic sends, `10s` failure timeout, keep-text on offline, global deduplicated error toasts (`B32`), and `RouteBoundary`.
- **Tests & CI:** Added `PresenceStateTest`, `RealtimeTest` (Redis DB 3 isolation), Vitest (`subscriptionManager.test.ts`, `cache.test.ts`), Playwright `e2e/two-users.spec.ts`, and `ci.yml` `e2e` job + `npm test`.

### File-by-File Changes (all 97 files; 4 bulk/generated grouped)

| Status | File | What Changed | Why |
|---|---|---|---|
| M | `.github/workflows/ci.yml` | Added `npm test` & `e2e` job (Postgres, Redis, `:bootJar`, Playwright) | Run unit & 2-browser E2E in CI |
| M | `CLAUDE.md` | Updated presence, WS, frontend state, and test commands | Align guide with M6 |
| M | `docs/BUGS.md` | Marked 15 M6 bugs fixed | Track closures |
| M | `docs/PLAN.md` | Ticked all M6 items + status note | Track completion |
| M | `frontend/.gitignore` | Ignored `test-results/` and `playwright-report/` | Keep test outputs untracked |
| A | `frontend/e2e/two-users.spec.ts` | Two-browser test (register, friend, DMs, reload, offline, logout) | Verify real-time end to end |
| M | `frontend/package.json` | Dropped Redux; added `vitest`, `@playwright/test`, `test`/`test:e2e` | React Query only + test runners |
| A | `frontend/playwright.config.ts` | Playwright config (`PW_CHANNEL`, Vite dev server, 90s timeout) | Configure E2E runs |
| M | `frontend/src/App.tsx` | Replaced Redux/WS/Status providers with `RealtimeSession` + `RouteBoundary` | Single session & error isolation |
| M | `frontend/src/components/chat/ChatArea.tsx` | Switched to `useMessages`; keyed input; scroll on `newestId` only | Fix leak (B18) & scroll-back |
| M | `frontend/src/components/chat/DirectMessage.tsx` | Guarded redirect with `isFetchedAfterMount` | Wait for real fetch |
| M | `frontend/src/components/chat/MessageInput.tsx` | `onSend: (content) => boolean`, keeps text on `false`, `maxLength=4000`, `aria-label`s | Preserve unsent text (B32) & a11y |
| M | `frontend/src/components/chat/MessageList.tsx` | `"Load older messages"`, pending/failed styling, `"Not delivered"` alert | Scroll-back & feedback (B32) |
| A | `frontend/src/components/common/RouteBoundary.tsx` | Error boundary keyed by `pathname` | Isolate route crashes |
| M | `frontend/src/components/friends/AddFriend.tsx` | Shortened helper text | Copy cleanup |
| M | `frontend/src/components/friends/FriendsList.tsx` | Added `aria-label`s on action buttons | A11y / E2E selectors |
| M | `frontend/src/components/layout/MainLayout.tsx` | Deduplicated `toast.error` via `{ id }` | Cleaner error toasts |
| M | `frontend/src/components/user/StatusIndicator.tsx` | Added `role="img"` and `aria-label` | A11y / E2E selectors |
| M | `frontend/src/components/user/UserStatusSelector.tsx` | Caught rejected status updates with `toast.error` | Surface failures (B32) |
| A | `frontend/src/features/messages/cache.test.ts` | 4 Vitest tests (dedup, `mergeUnconfirmed`, nonce, failure) | Test message cache |
| A | `frontend/src/features/messages/cache.ts` | Pure React Query helpers + `unconfirmed` map | Sole message store |
| A | `frontend/src/features/messages/useMessages.ts` | `useInfiniteQuery` + subscription + optimistic `nonce` + 10s fail timer | Replace Redux messages |
| M | `frontend/src/hooks/useChannels.ts` | Uses `useStompSubscription` on server topic + dedup | Fix B30, B31 |
| M | `frontend/src/hooks/useStatus.ts` | Rewritten onto `["presence"]` React Query key | Replace deleted providers |
| D | `frontend/src/hooks/useUserStatus.ts` | Deleted unused hook | Dead code cleanup |
| M | `frontend/src/lib/reactQuery.ts` | Global `QueryCache`/`MutationCache` `onError` toasts | Surface failed requests (B32) |
| M | `frontend/src/providers/AuthProvider.tsx` | `resetMessages()` → `forgetUnconfirmed()` | Drop Redux dependency |
| D | `frontend/src/providers/FriendStatusProvider.tsx` | Deleted legacy `/topic/status` provider | Replaced by `events.ts` (B15, B27) |
| D | `frontend/src/providers/IdleProvider.tsx` | Deleted log-only idle provider | Replaced by `usePresenceSignals` (B26, B43) |
| D | `frontend/src/providers/PresenceProvider.tsx` | Deleted legacy polling/heartbeat provider | Replaced by `RealtimeSession` |
| D | `frontend/src/providers/StatusProvider.tsx` | Deleted composition wrapper | No longer needed |
| D | `frontend/src/providers/WebSocketProvider.tsx` | Deleted legacy provider | Replaced by `src/realtime/` (B18, B47) |
| A | `frontend/src/realtime/RealtimeSession.tsx` | Auth-bound socket, reconnect invalidation, 4 user queues, worker heartbeat + 15s activity | Central realtime lifecycle (B26, B32) |
| A | `frontend/src/realtime/events.ts` | Discriminated `ServerEvent` union + version check + `applyEvent` | Unified handler & dedup (B27, B30, B49) |
| A | `frontend/src/realtime/hooks.ts` | `useStompSubscription` & `useRealtimeConnected` | Safe subscription API (B18) |
| A | `frontend/src/realtime/realtime.ts` | Singleton STOMP `Client` + `SubscriptionManager` | One socket app-wide (B33, B47) |
| A | `frontend/src/realtime/subscriptionManager.test.ts` | 5 Vitest tests for ref-counting, reconnect, offline publish, double unsubscribe | Verify manager invariants |
| A | `frontend/src/realtime/subscriptionManager.ts` | Ref-counted STOMP subscription registry | One sub per destination (B18, B47) |
| A | `frontend/src/realtime/ticker.worker.ts` | Web Worker posting `"tick"` every `10s` | Avoid background-tab throttling |
| M | `frontend/src/services/message.service.ts` | Optional `before` cursor returning raw `MessagePage` | Support `useInfiniteQuery` |
| D | `frontend/src/store/hooks.ts` | Deleted Redux hooks | Redux removed |
| D | `frontend/src/store/messages/messages.slice.ts` | Deleted Redux slice | Redux removed |
| D | `frontend/src/store/messages/messages.thunks.ts` | Deleted Redux thunk | Redux removed |
| D | `frontend/src/store/messages/messages.types.ts` | Deleted Redux types | Redux removed |
| D | `frontend/src/store/store.ts` | Deleted Redux store | Redux removed |
| M | `frontend/src/types/message.ts` | Added `nonce?`, `pending?`, `failed?`; dropped unused `MessageRequest` | Optimistic send tracking |
| D | `frontend/src/websocket/friends.events.ts` | Deleted old friend event router | Consolidated into `realtime/events.ts` |
| D | `frontend/src/websocket/message.socket.ts` | Deleted Redux-coupled socket helpers | Replaced by `useMessages` (B18) |
| M | `src/main/java/com/discordclone/config/OpenApiConfig.java` | Exported `WsEventType` string-enum schema | Drive TS exhaustiveness (B49) |
| D | `src/main/java/com/discordclone/config/RedisConfig.java` | Deleted manual `StringRedisTemplate` config | Boot auto-configures it |
| D | `src/main/java/com/discordclone/config/RedisKeyExpirationListenerConfig.java` | Deleted keyspace-expiry listener config | No keyspace events used (B14) |
| A | `src/main/java/com/discordclone/config/SchedulingConfig.java` | `@EnableScheduling`, UTC `Clock` bean, `scheduled-` pool | Sweeper & testable time |
| M | `src/main/java/com/discordclone/config/WebSocketConfig.java` | `10s/10s` heartbeats, transport limits, thread pool sizing | Detect dead sockets & bound load (B33) |
| D | `src/main/java/com/discordclone/constants/PresenceKeys.java` | Deleted old key builders (incl. `last_seen`) | Replaced by `PresenceStore` (B43) |
| M | `src/main/java/com/discordclone/controller/StatusWebSocketController.java` | Passed `sessionId` into `handleHeartbeat` | Track open sessions (B51) |
| M | `src/main/java/com/discordclone/controller/UserStatusController.java` | `@PreAuthorize("@perm.canSeePresence(#userId, principal.id)")` | Restrict presence reads (B15) |
| A | `src/main/java/com/discordclone/dto/DeletedMessage.java` | Record `(String id, Long channelId)` | Unified `MESSAGE_DELETED` payload (B49) |
| M | `src/main/java/com/discordclone/exception/WebSocketExceptionHandler.java` | Wrapped errors in `WsEvent(ERROR, ...)` | Uniform envelope (B49) |
| M | `src/main/java/com/discordclone/payload/MessageRequest.java` | Added `@Size(max=64) nonce` + 2-arg ctor | Echo nonce for optimistic sends |
| M | `src/main/java/com/discordclone/payload/MessageResponse.java` | Added `nonce` | Correlate pending placeholder |
| A | `src/main/java/com/discordclone/presence/FriendDirectory.java` | Redis-cached friend usernames (`10m`, `" "` sentinel) | Fast scoped fan-out (B15) |
| A | `src/main/java/com/discordclone/presence/FriendshipChangeListener.java` | `AFTER_COMMIT` cache invalidation + initial status push | Keep friend cache fresh (B15) |
| A | `src/main/java/com/discordclone/presence/FriendshipChanged.java` | Domain event record `(firstUserId, secondUserId)` | Trigger listener |
| A | `src/main/java/com/discordclone/presence/PresenceChange.java` | Record `(Long userId, UserStatus status)` | `PRESENCE_CHANGED` payload (B49) |
| A | `src/main/java/com/discordclone/presence/PresenceNotifier.java` | Publishes to `/user/queue/presence` for friends + self | Scoped delivery (B15) |
| A | `src/main/java/com/discordclone/presence/PresenceProperties.java` | `@ConfigurationProperties("app.presence")` | Central timing config |
| A | `src/main/java/com/discordclone/presence/PresenceState.java` | Pure `resolve(now, props)` (liveness → custom → activity) | Fix custom-over-offline (B25) |
| A | `src/main/java/com/discordclone/presence/PresenceStore.java` | Hash + sorted sets + `DISCONNECT`/`SWEEP`/`ANNOUNCE` Lua scripts | Atomic presence (B14, B41, B51) |
| A | `src/main/java/com/discordclone/presence/PresenceSweeper.java` | `@Scheduled(PT1S)` sweeper calling `expireDeparted()` | Detect silent/grace departures (B14, B51) |
| M | `src/main/java/com/discordclone/repository/FriendshipRepository.java` | Added `areFriends(first, second)` | Support `canSeePresence` (B15) |
| M | `src/main/java/com/discordclone/repository/MemberRepository.java` | Added `shareAServer(userId, otherId)` | Support `canSeePresence` (B15) |
| M | `src/main/java/com/discordclone/security/PermissionService.java` | Added `canSeePresence(targetId, userId)` | Authorize presence reads (B15) |
| M | `src/main/java/com/discordclone/security/StompSecurityConfig.java` | Generalized `member(var, pred)`; added server channels & `/user/queue/presence`; removed global topics | Scope STOMP topics (B15, B31) |
| M | `src/main/java/com/discordclone/service/ChannelService.java` | Emits `CREATED`/`UPDATED`/`DELETED` to server topic | Scoped channel events (B31, B49) |
| M | `src/main/java/com/discordclone/service/KafkaMessageEventPublisher.java` | Wrapped `MESSAGE_CREATED`/`ERROR` in `WsEvent` | Uniform envelope (B49) |
| M | `src/main/java/com/discordclone/service/LocalMessageEventPublisher.java` | Wrapped `MESSAGE_CREATED` in `WsEvent` | Uniform envelope (B49) |
| M | `src/main/java/com/discordclone/service/MessageService.java` | Echoed `nonce`; wrapped edit/delete in `WsEvent` | Optimistic send + envelope (B49) |
| D | `src/main/java/com/discordclone/service/PresenceExpirationListener.java` | Deleted key-expiry handler | Replaced by sweeper (B14, B41) |
| M | `src/main/java/com/discordclone/service/UserStatusService.java` | Replaced methods with `connected`/`disconnected`/`expireDeparted` | Match new lifecycle |
| M | `src/main/java/com/discordclone/service/impl/FriendshipServiceImpl.java` | Published `FriendshipChanged` on accept/remove/block | Refresh friend cache (B15) |
| M | `src/main/java/com/discordclone/service/impl/UserStatusServiceImpl.java` | Rewritten onto `PresenceStore`, `Notifier`, `Clock`; added `restoreCustomStatus` | Reliable presence (B14, B15, B25, B41, B43, B51) |
| M | `src/main/java/com/discordclone/websocket/destination/WsDestinations.java` | Centralized `PRESENCE`, `ERRORS`, `channelMessages`, `serverChannels` | Single destination source (B15, B31) |
| M | `src/main/java/com/discordclone/websocket/event/WsEvent.java` | `record WsEvent(type, version=1, payload)` | Versioned envelope (B49) |
| M | `src/main/java/com/discordclone/websocket/event/WsEventType.java` | Aligned enum; dropped `USER_ONLINE`/`USER_OFFLINE` | Match emitted events (B49) |
| M | `src/main/java/com/discordclone/websocket/listener/WebSocketEventListener.java` | Wired connect/disconnect to `UserStatusService` | Grace-period tracking (B51) |
| M | `src/test/java/com/discordclone/integration/IntegrationTest.java` | 2-arg `MessageRequest` | Match updated ctor |
| M | `src/test/java/com/discordclone/integration/KafkaOutageTest.java` | 2-arg `MessageRequest` | Match updated ctor |
| A | `src/test/java/com/discordclone/integration/RealtimeTest.java` | 6 Redis DB-3 tests (grace, multi-tab, drop, privacy, channel scope, heartbeats) | End-to-end realtime tests |
| M | `src/test/java/com/discordclone/integration/StompSecurityTest.java` | Added `/topic/status` to denied subscriptions | Verify B15 |
| A | `src/test/java/com/discordclone/presence/PresenceStateTest.java` | Boundary tests for `resolve` and custom expiry | Test state machine (B25) |
| M | `src/test/java/com/discordclone/service/ChannelServiceTest.java` | Expected `/topic/servers/1/channels` | Verify B31 |
| M | `src/test/java/com/discordclone/service/MessageServiceTest.java` | Expected `WsEvent` payloads on `.../messages` | Verify B49 |
| D | `src/test/java/com/discordclone/service/UserStatusServiceTest.java` | Deleted stale test | Replaced by `PresenceStateTest` & `RealtimeTest` |
| M | **Bulk/generated (4 files):** `frontend/eslint-suppressions.json` (`−15`), `frontend/openapi.json` (`+4`), `frontend/package-lock.json` (`695 ±`), `frontend/src/api/schema.d.ts` (`+2`) | Lockfile for Redux removal + Vitest/Playwright; `WsEventType` schema; lint baseline shrunk | Generated artifacts & lockfile |

### Deletions & Removals
- Deleted 18 files: 5 Redux store files, 8 legacy frontend WS/presence files (`WebSocketProvider`, `StatusProvider`, `PresenceProvider`, `IdleProvider`, `FriendStatusProvider`, `friends.events`, `message.socket`, `useUserStatus`), 4 Redis keyspace-notification files (`RedisConfig`, `RedisKeyExpirationListenerConfig`, `PresenceKeys`, `PresenceExpirationListener`), and stale `UserStatusServiceTest`.
- Removed `@reduxjs/toolkit`, `react-redux`, `/topic/status`, `/topic/channels`, and `.../messages/delete`.

### Verification & Caveats
- Added `PresenceStateTest`, `RealtimeTest`, Vitest tests (`subscriptionManager`, `cache`), and Playwright `two-users.spec.ts`.
- `PresenceStore`'s Lua scripts build dynamic key names (standalone Redis; would need hash tags for Redis Cluster). `FriendDirectory`'s `" "` sentinel assumes no spaces in usernames. Single-instance broker pushes remained until M8 (`ClusterBus`). `useMessages.ts` does not clear its `10s` `setTimeout` on unmount (safe no-op if already settled).

---

## M7 — Transactional Outbox, Fan-Out, and Operable Consumer

- **Commit:** `f6f69bb` (2026-11-26) — `feat(m7): transactional outbox, per-instance fan-out and an operable consumer` (24 files, +546 / −181)
- **IDs:** Fixes **B10, B56, B58**.

### Goal & Why
Eliminate dual-write / premature-visibility risks on the `kafka` profile by persisting messages and an `outbox` row in the same database transaction, relaying to Kafka in order across broker outages, fanning out to every backend instance's sockets via per-instance consumer groups, and making the `consumer` module containerized, probe-ready, and monitored.

### Key Changes & Additions
- **Schema & contract:** Added `V8__outbox.sql` (`outbox(id bigserial, message_key, payload, created_at)`). Added optional `nonce` and `recipients` to `contract/MessageCreatedV1`.
- **Transactional outbox & shared persistence (`B56`):**
  - Renamed `LocalMessagePersistenceService` → `DatabaseMessagePersistenceService` (removed `@Profile("local")`). Deleted `NoOpMessagePersistenceService`, `KafkaMessageEventPublisher`, and `KafkaSendConfig`.
  - Added `kafka/OutboxMessageEventPublisher`: saves message + `outbox` row atomically + publishes `OutboxFilled` event.
  - Added `kafka/OutboxRelay`: triggered `AFTER_COMMIT` and polled every `PT1S`, uses PostgreSQL `pg_try_advisory_xact_lock(0x6F7574626F78L)` so one instance drains at a time, batches 100 rows ordered by `id`, sends synchronously with 15s ack timeout, stops on first failure, deletes acked rows.
- **Per-instance fan-out:** Added `kafka/MessageFanOut` (`groupId = "fanout-${app.instance-id}"`, `auto.offset.reset=latest`) pushing `WsEvent(MESSAGE_CREATED)` to local sockets.
- **Consumer operations (`B10`, `B58`):** Added `spring-boot-starter-web`, `actuator`, `micrometer-registry-prometheus` (port `8081`, readiness `readinessState,db,listeners`), `ListenersHealthIndicator`, non-root multi-stage `consumer/Dockerfile` (UID `10001`, readiness `HEALTHCHECK`), `consumer` service in `docker-compose.yml` (`profiles: ["kafka"]`), and `ops/prometheus/alerts.yml` (3 alert rules: `MessageConsumerLagging`, `MessageConsumerDown`, `MessagesDeadLettered`).
- **Tests:** Added `org.testcontainers:kafka` to root; rewrote `KafkaOutageTest` (asserts both `messages` and `outbox` persist offline); added `KafkaPipelineTest` (20 ordered messages); extended `consumer/PersistenceTest` for probes and exact alert metric names.

### File-by-File Changes (all 24 files)

| Status | File | What Changed | Why |
|---|---|---|---|
| M | `.dockerignore` | Ignored `**/build/`, `**/node_modules/`, `*.tar.gz`, `DiscordClone.git/` | Shrink Docker build contexts |
| M | `CLAUDE.md` | Documented outbox + fan-out & consumer compose/port 8081 | Align docs with M7 |
| M | `build.gradle` | Added `testImplementation 'org.testcontainers:kafka'` | Real-Kafka tests in root |
| A | `consumer/Dockerfile` | Multi-stage `gradle:8.12.1-jdk17` → `temurin:17-jre`, non-root UID 10001, port 8081, `HEALTHCHECK` | Containerize consumer securely (B10, B58) |
| M | `consumer/build.gradle` | Added `web`, `actuator`, `micrometer-registry-prometheus` | Expose health & Prometheus (B58) |
| A | `consumer/src/main/java/com/discordclone/consumer/ListenersHealthIndicator.java` | `UP` iff listener containers exist & all running | Catch stopped consumers (B58) |
| M | `consumer/src/main/resources/consumer.properties` | Enabled web server on `8081`, probes, readiness group | Operational HTTP endpoints (B58) |
| M | `consumer/src/test/java/com/discordclone/consumer/PersistenceTest.java` | `RANDOM_PORT` + `@AutoConfigureObservability`; checked probes & lag/DLT metrics | Verify alert metric names |
| M | `contract/src/main/java/com/discordclone/contract/MessageCreatedV1.java` | Added optional `nonce` and `recipients` | Optimistic echo & DM fan-out |
| M | `docker-compose.yml` | Added `consumer` (`profiles: ["kafka"]`, `127.0.0.1:8081:8081`) | Run consumer from this repo (B10) |
| M | `docs/BUGS.md` | Marked B10, B56, B58 fixed | Track closures |
| M | `docs/PLAN.md` | Ticked all M7 checkboxes + status note | Track completion |
| A | `ops/prometheus/alerts.yml` | 3 alert rules (`Lagging`, `Down`, `DeadLettered`) | Operational alerting (B56, B58) |
| D | `src/main/java/com/discordclone/config/KafkaSendConfig.java` | Deleted `kafkaSendExecutor` bean | Superseded by `OutboxRelay` |
| A | `src/main/java/com/discordclone/kafka/MessageFanOut.java` | Per-instance `fanout-${app.instance-id}` listener | Deliver to every instance's sockets |
| A | `src/main/java/com/discordclone/kafka/OutboxMessageEventPublisher.java` | Saves message + `outbox` row + `OutboxFilled` event | Eliminate dual-write / premature visibility (B56) |
| A | `src/main/java/com/discordclone/kafka/OutboxRelay.java` | Advisory-locked batch relay with `AFTER_COMMIT` + `PT1S` poll | Ordered at-least-once publishing |
| R072 | `src/main/java/com/discordclone/service/LocalMessagePersistenceService.java` → `src/main/java/com/discordclone/service/DatabaseMessagePersistenceService.java` | Renamed; removed `@Profile("local")` | Persist in DB for both profiles |
| D | `src/main/java/com/discordclone/service/KafkaMessageEventPublisher.java` | Deleted direct producer/broadcaster | Replaced by outbox + fan-out |
| D | `src/main/java/com/discordclone/service/NoOpMessagePersistenceService.java` | Deleted no-op stub | Both profiles persist |
| M | `src/main/resources/application-kafka.properties` | Added `app.instance-id` & fan-out deserializer config | Safe per-instance groups |
| A | `src/main/resources/db/migration/V8__outbox.sql` | Created `outbox` table | Atomic event staging |
| M | `src/test/java/com/discordclone/integration/KafkaOutageTest.java` | Verifies fast return + `messages` & `outbox` rows offline | Test outbox durability |
| A | `src/test/java/com/discordclone/integration/KafkaPipelineTest.java` | Testcontainers Kafka test: 20 ordered messages outbox → fan-out | Verify end-to-end Kafka pipeline |

### Deletions & Removals
- Deleted `KafkaSendConfig.java`, `KafkaMessageEventPublisher.java`, `NoOpMessagePersistenceService.java`; removed `@Profile("local")` from `DatabaseMessagePersistenceService` and `spring.main.web-application-type=none` from `consumer.properties`.

### Verification & Caveats
- Added `KafkaPipelineTest` and expanded `KafkaOutageTest` & `consumer/PersistenceTest`.
- Consumer's `INSERT ... ON CONFLICT DO NOTHING` is now a harmless no-op repeat for app-sent messages (kept for other producers). Prometheus server itself is not added to `docker-compose.yml` (rules file only). A corrupt JSON row in `outbox` would block subsequent rows behind it until manually inspected/removed.

---

## M8 — Multi-Instance Scaling, Observability, and Hardening

- **Commit:** `95a690f` (2026-11-26) — `feat(m8): run several instances with health checks, metrics and hardened images` (41 files, +1,238 / −1,063)
- **IDs:** No assigned bug IDs; implements the core scaling, observability, upgrade, container, and security-scanning items from `docs/PLAN.md`.

### Goal & Why
Allow multiple backend replicas behind a load balancer to deliver channel messages, DMs, presence, and sign-outs seamlessly; replace the custom `/health` endpoint with Actuator probes, Prometheus metrics, structured JSON logs, and opt-in OpenTelemetry tracing; upgrade core libraries; harden images; and add supply-chain CI checks.

### Key Changes & Additions
- **Multi-instance clustering (`ClusterBus`):** Added Redis pub/sub `ClusterBus` (`cluster:events`) + single-threaded `ClusterBusConfig` (falls back to local delivery on `DataAccessException`). Rerouted `ChatBroadcaster`, `PresenceNotifier`, and `LoginSessions` through `ClusterBus`. Added `StompSessionRegistry.size()`. Verified with `ClusterTest` (2 full Spring contexts sharing Postgres/Redis) and removed `database=3` workaround from `RealtimeTest`.
- **Probes, metrics, logs & tracing:**
  - Deleted `HomeController` (`/health`). Enabled Actuator `/livez` & `/readyz` (`readinessState,db,redis`) on port 8080; isolated management endpoints (`health,info,prometheus,metrics`) on `MANAGEMENT_PORT=9091`. Added `KafkaHealthIndicator` (2s timeout, excluded from readiness).
  - Metrics: `stomp.sessions` gauge (`MetricsConfig`), `outbox.backlog` gauge (`OutboxRelay`), `presence.transitions` counter (`PresenceNotifier`), `messages.sent` counter (`MessageService`).
  - Logs & tracing: `LogContext` MDC (`userId`, `sessionId` on STOMP), `JwtAuthenticationFilter` MDC (`userId` on HTTP), ECS JSON console logs (`LOG_FORMAT=ecs`), removed `show-sql`/DEBUG noise, added OTel bridge/OTLP exporter (off by default, `TRACING_EXPORT=false`, 10% sample rate), Kafka observation enabled.
- **Upgrades & cleanup:**
  - Spring Boot `3.2.2 → 3.5.16`, Dependency Management `1.1.4 → 1.1.7`, springdoc `2.3.0 → 2.8.14` (OpenAPI `3.0.1 → 3.1.0`), jjwt `0.11.5 → 0.12.7` (`JwtService` migrated to `verifyWith`), ArchUnit `1.3.0 → 1.5.1`, BOM-managed Postgres, added `flyway-database-postgresql`, removed explicit `jackson-databind`, migrated `@SpyBean` → `@MockitoSpyBean`.
  - Frontend `package.json`: dropped 6 unused packages (`framer-motion`, `react-icons`, `react-query` v3, `socket.io-client`, `sockjs`, `sockjs-client`); installed `react-virtuoso` (`^4.18.24`, *not yet imported*).
  - Converted `CustomUserDetailsService` to constructor injection.
- **Hardened images, 2-replica compose & nginx:** Layered multi-stage `Dockerfile` (non-root UID `10001`, `/livez` check), `frontend/Dockerfile` (`node:22-alpine`, build-arg `VITE_API_BASE_URL`, nginx `HEALTHCHECK`), simplified `frontend/nginx.conf`, new `ops/nginx/lb.conf` (WS upgrade + 60s timeout), `app` compose profile (2 `backend` replicas + `lb` + `frontend` + healthchecks everywhere), `E2E_BASE_URL` in `playwright.config.ts`.
- **Supply-chain CI:** Added `.github/dependabot.yml`, `.github/workflows/codeql.yml` (Java + JS/TS), plus `dependency-review` and Trivy container scans (`CRITICAL`, `ignore-unfixed: true`) in `ci.yml` (also `/health` → `/readyz`).

### File-by-File Changes (all 41 files; 3 generated grouped)

| Status | File | What Changed | Why |
|---|---|---|---|
| M | `.env.example` | Added `LOG_FORMAT`, `TRACING_EXPORT`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | Document observability flags |
| A | `.github/dependabot.yml` | Weekly updates for Gradle, npm, Docker, Compose, Actions | Automated dependency hygiene |
| M | `.github/workflows/ci.yml` | `/health` → `/readyz`; added `dependency-review` & Trivy `images` jobs | Updated probe + CVE/image scanning |
| A | `.github/workflows/codeql.yml` | CodeQL for `java-kotlin` & `javascript-typescript` | Static security scanning |
| M | `CLAUDE.md` | Documented `ClusterBus` rule, ports, probes, logs, tracing | Align guide with M8 |
| M | `Dockerfile` | Layered build (`jarmode=tools`), non-root UID 10001, `/livez` check | Hardened smaller backend image |
| M | `build.gradle` | Boot `3.5.16`, DM `1.1.7`, springdoc `2.8.14`, jjwt `0.12.7`, ArchUnit `1.5.1`, Actuator/OTel/Prometheus/`flyway-database-postgresql` | Platform upgrade & observability |
| M | `consumer/build.gradle` | BOM-managed Postgres; `testRuntimeOnly flyway-database-postgresql` | Boot 3.5 / Flyway 11 alignment |
| M | `docker-compose.yml` | Added `app` profile (2 `backend`, `lb`, `frontend`) & healthchecks | Multi-replica local stack |
| M | `frontend/Dockerfile` | `node:22-alpine`, `npm ci`, `ARG VITE_API_BASE_URL`, nginx `HEALTHCHECK` | Reproducible frontend image |
| M | `frontend/nginx.conf` | Removed stale `/api/` proxy to `backend:8082` | Browser calls `VITE_API_BASE_URL` directly |
| M | **Bulk/generated (3 files):** `frontend/openapi.json` (`34 ±`), `frontend/package-lock.json` (`1,358 ±`), `frontend/src/api/schema.d.ts` (`39 ±`) | OpenAPI `3.0.1 → 3.1.0`, dropped `/health`, npm lockfile pruned 6 deps + added `react-virtuoso` | Regenerated contract & lockfile |
| M | `frontend/package.json` | Dropped 6 unused packages; added `react-virtuoso` `^4.18.24` | Prune unused deps |
| M | `frontend/playwright.config.ts` | Added `E2E_BASE_URL` override | Run E2E against compose stack |
| A | `ops/nginx/lb.conf` | Load balancer with WS upgrade headers, forwarded headers, `60s` timeout | Front multiple backend replicas |
| A | `src/main/java/com/discordclone/cluster/ClusterBus.java` | Redis pub/sub (`cluster:events`) fan-out + local fallback | Cross-instance pushes & sign-outs |
| A | `src/main/java/com/discordclone/cluster/ClusterBusConfig.java` | Single-threaded listener container & executor | Preserve event ordering |
| A | `src/main/java/com/discordclone/config/LogContext.java` | `ExecutorChannelInterceptor` setting MDC `userId`/`sessionId` | Correlate STOMP logs |
| A | `src/main/java/com/discordclone/config/MetricsConfig.java` | Registered `stomp.sessions` gauge | Export WS session count |
| M | `src/main/java/com/discordclone/config/WebSocketConfig.java` | Registered `LogContext` on inbound channel | Apply MDC to STOMP frames |
| D | `src/main/java/com/discordclone/controller/HomeController.java` | Deleted `/health` controller | Replaced by Actuator probes |
| A | `src/main/java/com/discordclone/kafka/KafkaHealthIndicator.java` | `AdminClient.describeCluster` (2s timeout, `@Profile("kafka")`) | Report broker health without breaking readiness |
| M | `src/main/java/com/discordclone/kafka/OutboxRelay.java` | Registered `outbox.backlog` gauge | Monitor relay backlog |
| M | `src/main/java/com/discordclone/presence/PresenceNotifier.java` | Uses `ClusterBus`; increments `presence.transitions` | Cross-instance presence + metric |
| M | `src/main/java/com/discordclone/security/CustomUserDetailsService.java` | `@Autowired` field → constructor injection | Code cleanup |
| M | `src/main/java/com/discordclone/security/JwtAuthenticationFilter.java` | Sets/clears MDC `userId` | Correlate HTTP logs |
| M | `src/main/java/com/discordclone/security/JwtService.java` | Migrated to jjwt 0.12 (`SecretKey`, `verifyWith`) | Required for `0.12.7` |
| M | `src/main/java/com/discordclone/security/LoginSessions.java` | Calls `@Lazy ClusterBus.closeLogin` | Close sockets across all replicas |
| M | `src/main/java/com/discordclone/security/SecurityConfig.java` | Permitted `/livez`, `/readyz`, `/actuator/**`; dropped `/health` & `WebSecurityCustomizer` | Match Actuator probes |
| M | `src/main/java/com/discordclone/security/StompSessionRegistry.java` | Added `size()` | Support `stomp.sessions` gauge |
| M | `src/main/java/com/discordclone/service/ChatBroadcaster.java` | Sends via `ClusterBus` | Cross-instance broadcasts |
| M | `src/main/java/com/discordclone/service/MessageService.java` | Increments `messages.sent` counter | Track send rate |
| M | `src/main/resources/application.properties` | ECS JSON logs, mgmt port 9091, probes, OTel tracing, Kafka obs; dropped `show-sql`/DEBUG | Production observability defaults |
| M | `src/test/java/com/discordclone/integration/ApiContractTest.java` | `@SpyBean` → `@MockitoSpyBean ClusterBus` | Boot 3.5 & new broadcast path |
| A | `src/test/java/com/discordclone/integration/ClusterTest.java` | 2-instance test (channel, DM, presence, sign-out) | Verify multi-instance exit criterion |
| M | `src/test/java/com/discordclone/integration/IntegrationTest.java` | `management.server.port=0` | Avoid port 9091 clashes |
| M | `src/test/java/com/discordclone/integration/KafkaPipelineTest.java` | `@SpyBean` → `@MockitoSpyBean` | Boot 3.5 compatibility |
| M | `src/test/java/com/discordclone/integration/RealtimeTest.java` | Dropped Redis DB-3 workaround | Cross-instance `ClusterBus` works |
| M | `src/test/java/com/discordclone/integration/SessionTest.java` | HSTS test path `/health` → `/livez` | Follow deleted `HomeController` |

### Deletions & Removals
- Deleted `HomeController.java`; removed `/health` & `WebSecurityCustomizer` in `SecurityConfig`, explicit `jackson-databind` & pinned `postgresql:42.7.3`, 6 unused frontend packages, stale `/api/` proxy in `frontend/nginx.conf`, `show-sql`/DEBUG log noise, and `RealtimeTest` DB-3 override.

### Verification, Discrepancies & Caveats
- **Verified discrepancy vs. commit message:** `95a690f`'s commit message says *"PMD to 7"*, **but `build.gradle:112-115` still sets `pmd { toolVersion = '6.55.0' ... }`** (and `ignoreFailures = true`).
- **`react-virtuoso` unused:** Added to `frontend/package.json` (`^4.18.24`) but not imported anywhere in `frontend/src/`.
- **Root nginx image:** `frontend/Dockerfile` has no `USER` directive (runs `nginx:alpine` as default root), unlike backend & consumer Dockerfiles (UID `10001`).
- **Actuator exposure risk:** `SecurityConfig` permits `/actuator/**` globally; safe while `MANAGEMENT_PORT=9091` stays unexposed in compose, but would expose metrics publicly if `9091` is mapped or set to `8080`.
- **At-most-once `ClusterBus`:** Redis pub/sub drops messages during brief disconnects and falls back to local delivery on publish failure.
- **`docs/PLAN.md` not updated in `95a690f`:** All M8 checkboxes remain unchecked in `PLAN.md`.

---

## Cross-Cutting Hotspot Index (Files Touched in ≥ 4 Commits)

| Commits | File | Evolution Summary |
|---|---|---|
| 9 | `docs/PLAN.md` | M0–M7 tracked & ticked *(not updated in M8)* |
| 9 | `CLAUDE.md` | Updated continuously through M8 to reflect live architecture |
| 8 | `docs/BUGS.md` | Updated M0–M7 as B01–B60 moved to Fixed |
| 7 | `build.gradle` | M0 Redis/Sonar → M1 Testcontainers/ArchUnit → M2 `:contract` → M3 Flyway → M4 springdoc → M7 Kafka TC → M8 Boot 3.5/jjwt 0.12/OTel/Actuator |
| 6 | `docker-compose.yml` | M0 env/Kafka health → M0b script fix → M1 loopback → M2 DLT topic → M7 consumer → M8 `app` profile (2 replicas + `lb` + `frontend`) |
| 5 | `MessageServiceTest.java` | M0 compile → M1 authz/DM → M3 `Instant`/page → M4 `ChatBroadcast` → M6 `WsEvent` |
| 5 | `application.properties` | M0 env/cleanup → M3 Flyway/UTC → M4 `Duration` → M5 15m/CORS/cookie/rate limits → M8 probes/JSON logs/OTel |
| 5 | `MessageService.java` | M1 authz/DM → M3 cursor/`Instant` → M4 `ChatBroadcast` → M6 nonce/`WsEvent` → M8 `messages.sent` |
| 5 | `MessageController.java` | M0 String ID → M1 `@PreAuthorize` → M3 cursor → M4 `@Valid` → M5 `CHAT` rate limit |
| 4 | `SecurityConfig.java`, `WebSocketConfig.java`, `ChannelServiceTest.java`, `IntegrationTest.java`, `AuthProvider.tsx`, `DirectMessage.tsx`, `consumer/build.gradle`, `.env.example`, `frontend/package.json` + generated files | Core security, WS, test, frontend, and env files evolving across milestones |

---

## Known Gaps, Deferred Items & Owner-Only Actions

### Remaining M8 `docs/PLAN.md` Items Not Done in `95a690f`
- **Code quality:** Upgrade PMD `6.55.0 → 7.x` and set `ignoreFailures = false`; re-enable Checkstyle; add Spotless; set `"strict": true` in `frontend/tsconfig.node.json` (`tsconfig.app.json` is already `true`); rename `CreateChannelModel`/`CreateServerModel` → `...Modal`; consolidate hard-coded colors into MUI theme.
- **Code organization:** Remove remaining `@Autowired` field injection (`FriendController.java:23`, `FriendshipServiceImpl.java:35`); update root `README.md:67` (still says port `8082`); optional package-by-feature refactor.
- **Performance & a11y:** Wire `react-virtuoso` into `MessageList`; add fail-fast validation on missing or `/api`-suffixed `VITE_API_BASE_URL` in `frontend/src/config/api.ts:1` (currently just `import.meta.env.VITE_API_BASE_URL`); finish keyboard navigation / focus-state audit.
- **Tracking & hardening:** Check off completed M8 items in `docs/PLAN.md`; run `frontend/Dockerfile` nginx as non-root; lock down `/actuator/**` if `MANAGEMENT_PORT` is ever exposed.

### M9 — Product Gaps (`docs/PLAN.md`)
Server member list UI/endpoint · Leave/delete server & rename/delete channel UI · Edit/delete message UI · Invite landing page (`/invite/{code}`) · Unread counts & typing indicators · Avatars · Attachments (object storage) · Voice channels.

### Owner-Only Actions (`docs/PLAN.md`)
- **Rotate / revoke leaked historical secrets:** SonarCloud token and old JWT signing secret (still in git history).
- **GitHub settings & secrets:** Add `SONAR_TOKEN`, `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`; enable branch protection (require CI checks + PR) and GitHub secret scanning with push protection; verify first GitHub Actions run (`ci.yml`, `codeql.yml`, `docker-image.yml`).
- **Deployment config:** Set `ALLOWED_ORIGINS` and `COOKIE_SAME_SITE` (prefer same-site or `/api` proxy over `None`).
