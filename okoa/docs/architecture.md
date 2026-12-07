# Architecture

## Overview

```
 ┌──────────────────┐   ┌──────────────────┐   ┌──────────────────┐
 │  Okoa (drivers)  │   │  Okoa Partner    │   │  Okoa Console    │
 │  Expo / RN       │   │  Expo / RN       │   │  React + Vite    │
 │  iOS · Android   │   │  iOS · Android   │   │  (staff, web)    │
 └────────┬─────────┘   └────────┬─────────┘   └────────┬─────────┘
          │  HTTPS (REST /v1) + WebSocket (Socket.IO /realtime)    │
          └──────────────┬───────┴─────────────────────────────────┘
                         ▼
              ┌──────────────────────────┐        ┌───────────────────────┐
              │  API  (Node 22, Fastify) │──SMS──▶│ Africa's Talking      │
              │  auth · providers ·      │──Push─▶│ Expo Push → APNs/FCM  │
              │  requests · dispatcher · │        └───────────────────────┘
              │  places · admin · uploads│        ┌───────────────────────┐
              │  Socket.IO hub           │──────▶ │ S3-compatible storage │
              └────────────┬─────────────┘ presign│ (documents, photos)   │
                           ▼                      └───────────────────────┘
              ┌──────────────────────────┐
              │ PostgreSQL 16 + PostGIS  │
              └──────────────────────────┘
```

One TypeScript monorepo (npm workspaces):

| Path              | What it is                                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------- |
| `apps/driver`     | Driver app (Expo Router). Bundle id `africa.okoa.driver`.                                    |
| `apps/provider`   | Partner app (Expo Router, background location task). Bundle id `africa.okoa.partner`.        |
| `apps/admin`      | Staff console (React 19, React Router, TanStack Query).                                      |
| `packages/shared` | Domain model shared by every app and the API: types, zod schemas, pricing, geo, lifecycle.   |
| `packages/mobile` | UI kit and plumbing shared by both mobile apps: API client, auth, sockets, maps, components. |
| `services/api`    | REST + realtime API, dispatcher, migrations and seed data.                                   |

Sharing `packages/shared` means the request lifecycle, validation rules and wording are defined once; a change to, say,
which documents a tow operator needs updates the API, partner app and console together.

## Mobile apps

- **Expo SDK 58 / React Native 0.88**, one codebase per app for iOS and Android, built with EAS. Development builds use
  `expo-dev-client`; `eas.json` has `development`, `preview` (internal APK / ad-hoc) and `production` profiles.
- **Expo Router** with `Stack.Protected` guards: signed out → welcome / phone / code; signed in → the main app. The
  partner app adds a guard on verification status so unverified businesses only see the setup hub.
- **Server state** with TanStack Query; **session** with zustand, refresh token in the OS keychain/keystore
  (`expo-secure-store`), access token in memory only.
- **Maps** with `react-native-maps` (Apple Maps on iOS, Google Maps on Android — needs an Android Maps API key). A
  schematic web fallback keeps screens reviewable in a browser.
- **Location.** Drivers: foreground only, while requesting help or while a provider is assigned. Partners: foreground
  watch plus an OS background task (`expo-task-manager`, Android foreground service with a persistent notification)
  while online or on a job, with a 45-second heartbeat so a parked provider stays eligible for dispatch.
- **Notifications** via Expo Push. Android uses a dedicated high-importance `jobs` channel so offers ring through.
- **Uploads.** Documents are picked from the camera, gallery or files, then sent straight to storage with a presigned
  URL; the API only records the key once the object exists.

## API

- **Fastify 5** with helmet, CORS allow-list, global rate limit (300/min/IP) and stricter limits on sign-in routes.
  Errors use one JSON shape: `{ error: { code, message, details? } }`.
- **Validation** with the zod schemas from `packages/shared`.
- **Drizzle ORM** over node-postgres; SQL migrations in `services/api/drizzle`.
- **Modules:** `auth`, `me`, `providers` (partner profile, documents, availability, jobs), `requests` (driver side and
  dispatcher), `places` (nearby directory), `uploads` (local signed storage for development), `admin` (console).

### Authentication

- Phone + 6-digit SMS code. Codes are stored as HMAC hashes (server pepper), expire after 5 minutes, allow 5 attempts,
  can be resent after 30 seconds and at most 5 times an hour per number.
- JWT access tokens (15 minutes) and opaque refresh tokens (30 days) stored hashed in `sessions`. Refresh tokens rotate
  on every use; presenting an old one revokes the whole session (reuse detection).
- Staff sign in to the console with email and password (scrypt). The same session/refresh machinery applies; staff
  tokens carry a role (`reviewer` or `admin`) and cannot call user endpoints, and vice versa.

### Data model (main tables)

| Table                                                       | Notes                                                                                                                                       |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                                                     | Drivers and partner owners (one account can be both).                                                                                       |
| `providers`                                                 | Business profile, type, status, `location` and `live_location` (`geography(Point,4326)` with GiST indexes), online flag, rating aggregates. |
| `provider_documents`                                        | One row per upload; older versions are marked `superseded`, never deleted.                                                                  |
| `service_requests`                                          | Pickup/drop-off points, vehicle snapshot, estimate, final amount, status timestamps.                                                        |
| `request_offers`                                            | One per provider per request, with expiry; unique on (request, provider).                                                                   |
| `request_events`                                            | Status history shown as the timeline in both apps.                                                                                          |
| `ratings`                                                   | One per completed request.                                                                                                                  |
| `audit_logs`                                                | Every staff decision and document review, plus provider submissions.                                                                        |
| `sessions`, `otp_codes`, `push_tokens`, `staff`, `vehicles` | Supporting tables.                                                                                                                          |

Concurrency rules are enforced by the database, not just the code: partial unique indexes guarantee a driver has at
most one open request and a provider at most one assigned job, so two providers tapping _Accept_ at the same moment
cannot both win.

### Dispatch

The dispatcher keeps all of its state in Postgres, so any API instance can run it and a restart loses nothing.

1. When a request is created, find candidates: approved, of a type that fits the request
   (`providerTypesForRequest`), online, travelling to customers, seen in the last 3 minutes, within the search radius
   **and** their own service radius, not busy, not already offered this request.
2. Rank by distance (PostGIS KNN on `live_location`) and offer the job to the nearest batch (default 3). Each offer is
   pushed over the socket (`offer:new`) and as a push notification.
3. A sweep runs every 5 seconds: expire lapsed offers, move on to the next batch, widen the radius (5 → 10 → 20 → 40
   km), and expire searches older than 10 minutes.
4. Accepting is a single conditional update; the winner's other pending offers are withdrawn and every other offer for
   the request is closed (`offer:closed`).
5. If a provider cancels an accepted job, the request goes back to searching and is re-dispatched, excluding them.

Defaults live in configuration: `DISPATCH_OFFER_TTL_SECONDS`, `DISPATCH_BATCH_SIZE`, `DISPATCH_SEARCH_TIMEOUT_MINUTES`,
`PROVIDER_STALE_SECONDS`.

### Realtime

Socket.IO at `/realtime`, authenticated with the access token at handshake. Each socket joins `user:{id}`; sockets from
the partner app also join `provider:{id}`; a participant can join `request:{id}` while a job is active.

| Event              | Direction        | Purpose                                                                  |
| ------------------ | ---------------- | ------------------------------------------------------------------------ |
| `offer:new`        | server → partner | New job offer.                                                           |
| `offer:closed`     | server → partner | Offer taken, cancelled or expired.                                       |
| `request:updated`  | server → both    | Full request after any status change.                                    |
| `request:location` | server → both    | Live position of the other party during a job.                           |
| `provider:status`  | server → partner | Verification decision (approved, changes requested, …).                  |
| `location:update`  | client → server  | Position ping; partners' pings are throttled to one DB write every 10 s. |

Clients also poll at a low rate, so a dropped socket degrades to slightly slower updates rather than a stuck screen.
Running several API instances requires the Socket.IO Redis adapter (planned; see roadmap).

### Storage

`STORAGE_DRIVER=s3` uses presigned PUT (10 minutes) and GET (10 minutes) URLs against any S3-compatible bucket; files
are never public. `local` stores files on disk behind HMAC-signed URLs for development only — production refuses to
start with it, as it does with the console SMS driver.

## Console

A static single-page app (Vite build) that talks to the same API with staff tokens. The refresh token is kept in
`sessionStorage` (closing the tab ends the session) and the access token in memory. Document previews load through
short-lived signed URLs.

## Security checklist

- TLS everywhere; HSTS and security headers via helmet; CORS restricted to known console origins.
- No secrets in the apps: only the public API URL and the Google Maps key (restricted to the app's package/bundle).
- Phone numbers masked to providers until a job is assigned.
- Rate limits on sign-in, OTP and staff login; account-level OTP limits independent of IP.
- All staff actions audited; documents are never deleted, only superseded.
- Validation on every input with shared schemas; database constraints for invariants.

## Environments

| Environment | API                                     | Apps                                                    |
| ----------- | --------------------------------------- | ------------------------------------------------------- |
| Local       | `npm run dev:api` + Docker DB           | Expo Go / dev client on device or emulator, web preview |
| Staging     | `api.staging.okoa.africa` (placeholder) | EAS `preview` builds for internal testers               |
| Production  | `api.okoa.africa` (placeholder)         | EAS `production` builds via App Store / Play            |

The domain names are placeholders until the company's domain is confirmed.
