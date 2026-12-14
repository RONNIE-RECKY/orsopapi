# Okoa

Roadside help for drivers, and a jobs app for the businesses that provide it.

- **Okoa** (iOS, Android) — drivers request a mechanic, an auto electrician or a tow truck to where they are, or order
  fuel from a station they choose, see the price up front and who is online nearby, track the provider live, pay in
  the app or in cash, find verified garages, fuel stations, tyre services, auto electricians, parts dealers and
  washing bays nearby, and order spare parts (fitted if they want) or book car services from them.
- **Okoa Partner** (iOS, Android) — mechanics, tow operators, fuel stations, washing bays and other businesses sign up
  with their phone number, upload documents for verification, set their prices (stations: pump prices and stock), go
  online and receive nearby jobs, bill the driver in the app, sell parts and services through the shop, and pay their
  Okoa subscription and fees.
- **Okoa Console** (web) — the team verifies partners, watches partners and requests on a live map, monitors requests,
  shop orders and payments made in the app, runs partner billing and records payouts and refunds.

| Document                                                   | What it covers                                           |
| ---------------------------------------------------------- | -------------------------------------------------------- |
| [docs/strategy.md](docs/strategy.md)                       | Problem, product, business model, go-to-market, risks.   |
| [docs/architecture.md](docs/architecture.md)               | System design, data model, dispatch, realtime, security. |
| [docs/roadmap.md](docs/roadmap.md)                         | Delivery phases, team, launch checklist.                 |
| [docs/verification-policy.md](docs/verification-policy.md) | How the team reviews and approves partners.              |

## Repository layout

```
apps/
  driver/      Expo app for drivers
  provider/    Expo app for partner businesses
  admin/       React console for staff
packages/
  shared/      Domain types, validation schemas, pricing and lifecycle rules
  mobile/      Shared mobile UI kit, API client, auth and realtime
services/
  api/         Fastify API, dispatcher, Postgres/PostGIS schema and migrations
```

## Requirements

- Node.js 22 (see `.nvmrc`) and npm 10+
- Docker (for Postgres with PostGIS), or a local PostgreSQL 16 with PostGIS 3
- For the mobile apps: the Expo Go app or a development build on a phone, or an Android emulator / iOS simulator

## Getting started

```bash
npm install

# Database (creates `okoa` and `okoa_test`)
docker compose up -d db

# API
cp services/api/.env.example services/api/.env   # then set JWT_SECRET and OTP_PEPPER
npm run db:migrate
npm run db:seed        # sample verified businesses in Kampala + a console login
npm run dev:api        # http://localhost:4000

# Console
cp apps/admin/.env.example apps/admin/.env
npm run dev:admin      # http://localhost:5173

# Mobile apps (scan the QR code with Expo Go or a dev build)
npm run dev:driver
npm run dev:provider
```

In development the API prints SMS codes to its log instead of sending them, and the apps work out the API address
from the machine running Metro, so phones on the same Wi-Fi need no extra configuration. The seed creates a console
account from `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `services/api/.env`.

Press `w` in the Expo CLI to open either app in a browser. Native maps are replaced there by a schematic map so
layouts and flows can be reviewed without a device.

## Scripts

| Command              | What it does                                                    |
| -------------------- | --------------------------------------------------------------- |
| `npm run typecheck`  | Type-checks every workspace.                                    |
| `npm test`           | Unit tests (shared) and API integration tests (needs Postgres). |
| `npm run format`     | Formats the repository with Prettier.                           |
| `npm run db:migrate` | Applies database migrations.                                    |
| `npm run db:seed`    | Loads sample data.                                              |

API tests run against `TEST_DATABASE_URL` (default `postgres://okoa:okoa@localhost:5432/okoa_test`) and reset it on
each run.

## Configuration

### API (`services/api/.env`)

| Variable                               | Notes                                                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                         | Postgres connection string. PostGIS must be available.                                                 |
| `JWT_SECRET`, `OTP_PEPPER`             | Long random secrets. Never reuse between environments.                                                 |
| `JWT_ISSUER`, `JWT_AUDIENCE`           | Claims every access token must carry. Defaults: `okoa-api`, `okoa-apps`.                               |
| `PUBLIC_URL`                           | Public base URL of the API (used for local signed file URLs).                                          |
| `CORS_ORIGINS`                         | Comma-separated console origins.                                                                       |
| `TRUST_PROXY`                          | `false` unless behind a proxy: the number of hops, or the proxies' addresses (comma-separated).        |
| `SMS_DRIVER`, `AT_*`                   | `console` in development; `africastalking` in staging and production.                                  |
| `STORAGE_DRIVER`, `S3_*`               | `local` in development; `s3` (any S3-compatible bucket) elsewhere.                                     |
| `EXPO_PUSH_ACCESS_TOKEN`               | Optional, if enhanced push security is enabled on the Expo account.                                    |
| `DISPATCH_*`, `PROVIDER_STALE_SECONDS` | Dispatch tuning; defaults suit a city.                                                                 |
| `MIGRATE_ON_BOOT`                      | Run migrations when the server starts.                                                                 |
| `BILLING_*`                            | Partner subscription, fee percentages, pairing fees, free trial and grace period (see `.env.example`). |
| `PAYMENTS_DRIVER`                      | `sandbox` in development; `mtn_momo` for in-app mobile money; `manual` for cash-only drivers.          |
| `PAYMENTS_MERCHANT_CODE`               | Mobile money merchant code shown to partners; required with `manual`.                                  |
| `MOMO_*`                               | MTN MoMo Collections credentials and target environment; required with `mtn_momo`.                     |

Production refuses to start with the console SMS driver, local file storage or sandbox payments.

### Console (`apps/admin/.env`)

| Variable               | Notes                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `VITE_API_URL`         | Base URL of the API.                                                                  |
| `VITE_MAP_TILE_URL`    | Tile server for the live map. Defaults to OpenStreetMap, which is for light use only. |
| `VITE_MAP_ATTRIBUTION` | Attribution shown on the map for that tile server.                                    |

### Mobile apps (`apps/driver/.env`, `apps/provider/.env`)

| Variable                      | Notes                                                            |
| ----------------------------- | ---------------------------------------------------------------- |
| `EXPO_PUBLIC_API_URL`         | Leave empty in development. Set per build profile in `eas.json`. |
| `EXPO_PUBLIC_SUPPORT_PHONE`   | Support line shown in the apps; rows are hidden when unset.      |
| `EXPO_PUBLIC_PARTNER_URL`     | Driver app only: link to partner sign-up information.            |
| `GOOGLE_MAPS_ANDROID_API_KEY` | Required for Android builds (Google Maps SDK).                   |
| `EAS_PROJECT_ID`              | EAS project, needed for push notifications.                      |

## Building the apps

Both apps are standard Expo projects built with [EAS](https://docs.expo.dev/build/introduction/):

```bash
cd apps/driver           # or apps/provider
npx eas build --profile preview --platform android    # installable APK for testers
npx eas build --profile production --platform all     # store builds
npx eas submit --platform all
```

Bundle identifiers are `africa.okoa.driver` and `africa.okoa.partner`; change them in each `app.config.ts` before
the first store submission if the company uses a different domain.
