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
  (`expo-secure-store`), access token in memory only. The browser preview keeps the refresh token in `sessionStorage`,
  so closing the tab signs it out. All account data lives on the API; the apps cache it only in memory.
- **Look and motion.** A green palette (`packages/mobile/src/theme.ts`), flat vector illustrations drawn with
  `react-native-svg` (`components/illustrations.tsx`) and Reanimated motion (`components/motion.tsx`): items fade and
  rise in one after another, buttons and cards give under the finger, a radar pulse runs while a request is matched,
  and screens slide or fade between each other. Phones set to reduce motion get plain fades.
- **Maps** with `react-native-maps` (Apple Maps on iOS, Google Maps on Android — needs an Android Maps API key). A
  schematic web fallback keeps screens reviewable in a browser.
- **Location.** Drivers: foreground only, while requesting help or while a provider is assigned. Partners: foreground
  watch plus an OS background task (`expo-task-manager`, Android foreground service with a persistent notification)
  while online or on a job, with a 45-second heartbeat so a parked provider stays eligible for dispatch.
- **Notifications** via Expo Push. Android uses a dedicated high-importance `jobs` channel so offers ring through.
- **Uploads.** Documents and shop photos are picked from the camera, gallery or files, then sent straight to storage
  with a presigned URL; the API only records the key once the object exists and belongs to the business.

## API

- **Fastify 5** with helmet, CORS allow-list, rate limits (below) and a 1 MB body limit. Errors use one JSON shape:
  `{ error: { code, message, details? } }`. Logs redact authorization headers, cookies, tokens, passwords and phone
  numbers.
- **Rate limits.** Signed-in callers are counted per account, so people behind the same mobile network address do not
  share an allowance: 300 reads and 60 writes a minute. Anonymous callers are counted per IP (300 reads, 120 writes).
  Sign-in routes have their own tighter limits: 10 code requests and 20 code checks per 10 minutes per IP, 10 console
  logins per 15 minutes per IP. `X-Forwarded-For` is ignored unless `TRUST_PROXY` names the proxies in front of the
  API, so a caller cannot pick their own address to dodge a limit.
- **Validation** with the zod schemas from `packages/shared`.
- **Drizzle ORM** over node-postgres; SQL migrations in `services/api/drizzle`.
- **Modules:** `auth`, `me`, `providers` (partner profile, prices, documents, availability, jobs, catalogue, orders,
  billing), `requests` (driver side, pricing and dispatcher), `places` (nearby directory), `shop` (catalogue search and
  orders), `billing` (ledger, subscriptions, payments, payouts), `payments` (mobile money gateways and in-app
  payments), `uploads` (local signed storage for development), `admin` (console).

### Authentication

- Phone + 6-digit SMS code. Codes are stored as HMAC hashes (server pepper), expire after 5 minutes, allow 5 attempts,
  can be resent after 30 seconds and at most 5 times an hour per number.
- JWT access tokens (15 minutes) and opaque refresh tokens (30 days for the apps, 7 for the console) stored hashed in
  `sessions`. Each sign-in on a device is a session family; refresh tokens rotate on every use within the family, and
  presenting an old one ends that sign-in (reuse detection).
- Access tokens are signed with HS256 and carry an issuer (`JWT_ISSUER`) and audience (`JWT_AUDIENCE`). Verification
  pins the algorithm and checks both, so a token signed for another service with the same secret, an expired token or
  a tampered one is refused with 401.
- Access tokens also carry the sign-in they belong to (`sid`), and every request checks that sign-in is still live
  (cached for up to 15 seconds per API instance). Signing out, signing a device out from another, deleting the
  account or replaying a refresh token therefore locks the device out within seconds rather than when its token
  expires, and drops its realtime connection.
- `GET /v1/auth/sessions` lists the devices signed in to the account; `DELETE /v1/auth/sessions/:id` signs one out and
  `POST /v1/auth/sessions/sign-out-others` signs out every other device. Both apps show this under _Where you're
  signed in_.
- Staff sign in to the console with email and password (scrypt). Five wrong passwords for an email lock it for
  15 minutes, whether or not a staff member has that email, so the lock does not reveal which accounts exist. Staff
  tokens carry a role (`reviewer` or `admin`) and cannot call user endpoints, and vice versa; console refresh tokens
  are refused by the app refresh route and the other way round.
- Drivers can delete their account (`DELETE /v1/me`) once nothing is open. Their name, number, email, vehicles and push
  tokens are removed and every device is signed out; requests, orders and payments are kept for the businesses'
  records and show "Deleted account". An account that runs a business is closed through support.
- Production refuses to start with the example `JWT_SECRET` or `OTP_PEPPER`, a pepper shorter than 32 characters, the
  console SMS driver, local storage or sandbox payments.

### Data model (main tables)

| Table                                                       | Notes                                                                                                                                                                                                                                      |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `users`                                                     | Drivers and partner owners (one account can be both).                                                                                                                                                                                      |
| `providers`                                                 | Business profile, type, status, `location` and `live_location` (`geography(Point,4326)` with GiST indexes), online flag, rating aggregates, price list (`rates`), fuel prices and stock, trial end, renewal date, `billing_overdue_since`. |
| `provider_documents`                                        | One row per upload; older versions are marked `superseded`, never deleted.                                                                                                                                                                 |
| `service_requests`                                          | Pickup/drop-off points, vehicle snapshot, job type, pricing mode (`fixed` or `estimate`), price guide shown to the driver, locked quote, bill (amount, method, paid at), final amount, partner and driver fees, status timestamps.         |
| `request_offers`                                            | One per provider per request, with expiry and the quote that provider would be paid; unique on (request, provider).                                                                                                                        |
| `request_events`                                            | Status history shown as the timeline in both apps.                                                                                                                                                                                         |
| `ratings`                                                   | One per completed request.                                                                                                                                                                                                                 |
| `catalog_items`                                             | Parts and services a business sells: kind, category, price, fitting price (parts), stock (optional), vehicle fit, duration, photo. Archived, never deleted.                                                                                |
| `orders`                                                    | Shop orders: line snapshot (name, price and fitting at the time), pickup or delivery, payment method and paid at, totals, status timestamps, service fee.                                                                                  |
| `billing_charges`                                           | Append-only ledger of subscriptions, service and pairing fees, collections, payouts and adjustments (credits are negative). Unique per job, per order and per subscription month, so a fee is never charged twice.                         |
| `billing_payments`                                          | Partner payments: mobile money (pending until matched), or recorded by finance; confirmed or failed with a note.                                                                                                                           |
| `mobile_payments`                                           | Every payment made through the app: purpose, amount, payer's number, gateway reference, status, refund reference.                                                                                                                          |
| `audit_logs`                                                | Every staff decision and document review, plus provider submissions.                                                                                                                                                                       |
| `sessions`, `otp_codes`, `push_tokens`, `staff`, `vehicles` | Supporting tables.                                                                                                                                                                                                                         |

Concurrency rules are enforced by the database, not just the code: partial unique indexes guarantee a driver has at
most one open request and a provider at most one assigned job, so two providers tapping _Accept_ at the same moment
cannot both win.

### Pricing

Each partner keeps a price list (`rates`): diagnosis fee, jump start, new battery fitted, puncture repair, fit spare wheel,
tow hook-up and rate per km, fuel delivery base fee and rate per km, and shop delivery fee — only the ones that apply
to its business type. Stations also keep pump prices (`fuel_prices`) and the fuels they are out of
(`fuel_out_of_stock`).
`packages/shared/src/pricing.ts` holds the job catalogue and the quoting rules used by the API and both apps:

- A request has a **job** (`repair`, `jump_start`, `battery_replacement`, `puncture_repair`, `wheel_change`, `tow`,
  `fuel_delivery`). Every job except `repair` is **fixed**; `repair` is an **estimate**: each garage sets its own
  diagnosis fee, which drivers see before asking. On site the mechanic finds the fault and agrees the repair price
  with the driver, then bills it (`POST /v1/provider/jobs/:id/bill` with `{ repair }`); the bill is the diagnosis fee
  plus that repair price, itemised for both sides, and `0` bills the diagnosis alone.
- `quoteJob(job, rates, fuelPrices, context)` prices one partner's offer: tow = hook-up + per-km × road distance to the
  drop-off (rounded up to UGX 500); fuel = litres × the station's pump price + base delivery fee + per-km × road
  distance to the driver (rounded up to UGX 500), with the fuel marked as goods. Road distance is straight-line
  distance × 1.3.
- `POST /v1/requests/estimate` returns a **price guide**: the range of quotes from partners nearby who could take the
  job, or typical prices when none have priced it, how many of them are online and how far the nearest is, and the
  driver's service fee for the job (zero unless it is a repair).
- `GET /v1/requests/fuel-stations` lists stations nearby for a fuel and a number of litres, each with its full quote
  or the reason it cannot take the order (offline, no delivery, out of stock, no price, too far). A fuel request names
  the station (`providerId`) and is offered to that station only; if it declines or the offer lapses, the request
  expires with "choose another station".
- Each offer stores the quote for that partner; accepting copies it onto the request, locking the price.

**Bills.** Once the provider has arrived they send the bill (`POST /v1/provider/jobs/:id/bill`): the locked price for a
fixed job, the agreed amount for a repair. The driver pays it in the app (`POST /v1/requests/:id/pay` with
`mobile_money`, which sends a prompt to their phone) or chooses cash, which the provider confirms
(`POST /v1/provider/jobs/:id/cash`). A job cannot be completed until its bill is paid. The provider can change the
amount until then; a new bill cancels nothing already paid.

**Fees at pairing.** For a repair, `chargedAtPairing(job)` is true: accepting the offer charges the provider
`BILLING_PAIRING_FEE` on their ledger and asks the driver for `BILLING_CUSTOMER_SERVICE_FEE` by mobile money, instead
of a percentage at completion. The driver's fee is refunded if the request ends without anyone paired (it expires or
the driver cancels while searching); it is kept once a provider has been paired.

### Dispatch

The dispatcher keeps all of its state in Postgres, so any API instance can run it and a restart loses nothing.

1. When a request is created, find candidates: approved, not paused for billing, of a type that fits the job
   (`providerTypesForJob`), **with prices for that job** (and the requested fuel), online, travelling to customers,
   seen in the last 3 minutes, within the search radius **and** their own service radius, not busy, not already
   offered this request.
2. Rank by distance (PostGIS KNN on `live_location`) and offer the job to the nearest batch (default 3), each with its
   own quote. Each offer is pushed over the socket (`offer:new`) and as a push notification.
3. A sweep runs every 5 seconds: expire lapsed offers, move on to the next batch, widen the radius (5 → 10 → 20 → 40
   km), and expire searches older than 10 minutes.
4. Accepting is a single conditional update; the winner's other pending offers are withdrawn and every other offer for
   the request is closed (`offer:closed`).
5. If a provider cancels an accepted job, the request goes back to searching and is re-dispatched, excluding them.

Defaults live in configuration: `DISPATCH_OFFER_TTL_SECONDS`, `DISPATCH_BATCH_SIZE`, `DISPATCH_SEARCH_TIMEOUT_MINUTES`,
`PROVIDER_STALE_SECONDS`.

### Shop and orders

`GET /v1/shop/items` searches active items from approved, unpaused businesses within a radius (word-by-word match on
name, brand, vehicle fit, description and category), sorted by distance or price, and returns each with its business
and distance. An order (`POST /v1/orders`) holds up to 10 lines from one business, snapshots names and prices (and the
fitting price for lines the shop should fit), checks stock and — for delivery — the business's delivery fee and
service radius. It is paid in `cash` or by `mobile_money`. A mobile money order starts as `awaiting_payment`, the
payment prompt is sent at once, and the shop does not see the order until it is paid (`POST /v1/orders/:id/pay`
retries a failed payment). The business moves it through `placed → accepted → ready | out_for_delivery → completed`
(or declines with a reason); the driver can cancel until it is ready. Completing decrements tracked stock and charges
the order fee; a paid order also credits what was collected to the shop. A declined or cancelled paid order is
refunded. A sweep drops orders not paid within 30 minutes and cancels orders unanswered after 24 hours. Every change is
pushed as `order:updated` to both sides.

### Billing

Billing is a ledger: `billing_charges` and `billing_payments` are append-only and the balance is derived from them.

- **Trial.** Approving a business starts a free trial (`BILLING_TRIAL_DAYS`); the first subscription period starts when
  it ends.
- **Subscriptions.** A sweep (every 10 minutes) charges each approved business for every month it has started since
  its last renewal. A unique index on (business, period start) makes this safe to run on several instances.
- **Service fees.** Completing a fixed job or an order adds a fee charge in the same transaction:
  `BILLING_SERVICE_FEE_PERCENT` of the job amount less goods (fuel), or `BILLING_ORDER_FEE_PERCENT` of the items and
  fitting, rounded to UGX 100. A repair is charged `BILLING_PAIRING_FEE` when it is accepted instead.
- **Collections and payouts.** Money a driver pays in the app for a job or an order is credited to the partner as a
  `collection` charge (negative), so it settles what they owe first. A negative balance is what Okoa owes the partner:
  the console lists payouts due, and recording one adds a `payout` charge.
- **Standing.** Payments settle the oldest charges first (credits apply immediately). If the oldest unpaid charge is
  older than `BILLING_GRACE_DAYS`, the business is marked overdue: it is taken offline, excluded from dispatch and the
  shop, and cannot go back online until it pays. Paying clears the flag at once.
- **Partner payments.** With `PAYMENTS_DRIVER=manual`, a partner's mobile money payment is recorded as pending for
  finance to confirm or reject in the console. With a gateway, it is a payment prompt like any other and is confirmed
  when the gateway reports success. Staff can also record cash or bank payments, and admins can post adjustments.
  Every staff action is audited.

### Payments in the app

`mobile_payments` holds every payment a driver or partner makes through the app: the purpose (`service_fee`, `job`,
`order`, `partner_billing`), the amount, the number it was requested from, the gateway's reference and the status
(`pending → successful | failed`, then `refund_due → refunded` when money has to go back).

`PaymentService` asks the configured gateway (`modules/payments/gateway.ts`) for the money and, every 4 seconds, polls
pending payments until the gateway reports an outcome or `PAYMENTS_TIMEOUT_MINUTES` passes. Each purpose registers a
handler that runs once the outcome is known: the request or order is updated and both sides are told over the socket.
A payment that succeeds after its subject no longer needs it (the order was cancelled meanwhile) is marked
`refund_due`. Gateways:

- `MtnMomoGateway` — MTN MoMo Collections (`requesttopay`), with an API user, key and subscription key from the MoMo
  developer portal. Network errors and 5xx responses are treated as "try again", never as a decline.
- `SandboxGateway` — development and tests: approves at once, declines numbers ending in 000000, refunds instantly.
- No gateway (`manual`) — in-app payments are refused with `payments_unavailable`; drivers pay in cash and the driver
  service fee is zero.

Refunds are not sent automatically: the console lists payments marked `refund_due`, finance sends the money from the
collection account and records the reference.

### Realtime

Socket.IO at `/realtime`, authenticated with the access token at handshake. Each socket joins `user:{id}`; sockets from
the partner app also join `provider:{id}`; a participant can join `request:{id}` while a job is active.

| Event              | Direction        | Purpose                                                                    |
| ------------------ | ---------------- | -------------------------------------------------------------------------- |
| `offer:new`        | server → partner | New job offer.                                                             |
| `offer:closed`     | server → partner | Offer taken, cancelled or expired.                                         |
| `request:updated`  | server → both    | Full request after any status change.                                      |
| `request:location` | server → both    | Live position of the other party during a job.                             |
| `provider:status`  | server → partner | Verification decision (approved, changes requested, …) or a billing pause. |
| `order:updated`    | server → both    | Full shop order after any status change.                                   |
| `location:update`  | client → server  | Position ping; partners' pings are throttled to one DB write every 10 s.   |

Clients also poll at a low rate, so a dropped socket degrades to slightly slower updates rather than a stuck screen.
Running several API instances requires the Socket.IO Redis adapter (planned; see roadmap).

### Storage

`STORAGE_DRIVER=s3` uses presigned PUT (10 minutes) and GET (10 minutes) URLs against any S3-compatible bucket; files
are never public. `local` stores files on disk behind HMAC-signed URLs for development only — production refuses to
start with it, as it does with the console SMS driver.

## Console

A static single-page app (Vite build) that talks to the same API with staff tokens. The refresh token is an `httpOnly`,
`SameSite=Strict` cookie scoped to `/v1/admin/auth`, so page scripts never see it and nothing about the session is
kept in browser storage; the access token is held in memory. The sign-in routes also require an `x-okoa-console`
header, which forces a CORS preflight that only allowed origins pass. The console and API must share a registrable
domain (for example `console.okoa.africa` and `api.okoa.africa`) for the cookie to be sent. Document previews load through
short-lived signed URLs. Pages load on first visit; the live map uses Leaflet with a configurable tile server
(`VITE_MAP_TILE_URL`, OpenStreetMap by default — use a commercial or self-hosted tile service in production) and polls
`GET /v1/admin/live` every 10 seconds for online partners (last reported position) and open requests. The payments page
lists every in-app payment and records refunds; billing lists payouts due and records them.

## Security checklist

- TLS everywhere; HSTS and security headers via helmet; CORS restricted to known console origins.
- No secrets in the apps: only the public API URL and the Google Maps key (restricted to the app's package/bundle).
- Every query is scoped to the caller: drivers reach only their own requests, orders, payments and vehicles; partners
  only their own offers, jobs, orders and catalogue; another account's id answers 404, not 403, so ids cannot be
  probed. `test/security.test.ts` checks this for each resource.
- Phone numbers masked to providers until a job is assigned and again once it is over; shops see a customer's number
  only while the order is open.
- Session-bound access tokens with remote sign-out; refresh-token rotation with reuse detection.
- Per-account rate limits on writes, OTP and console login limits per IP, account-level OTP limits per number and a
  console lockout per email.
- Logs never carry tokens, cookies, passwords or phone numbers.
- All staff actions audited; documents are never deleted, only superseded.
- Validation on every input with shared schemas; database constraints for invariants.

## Environments

| Environment | API                                     | Apps                                                    |
| ----------- | --------------------------------------- | ------------------------------------------------------- |
| Local       | `npm run dev:api` + Docker DB           | Expo Go / dev client on device or emulator, web preview |
| Staging     | `api.staging.okoa.africa` (placeholder) | EAS `preview` builds for internal testers               |
| Production  | `api.okoa.africa` (placeholder)         | EAS `production` builds via App Store / Play            |

The domain names are placeholders until the company's domain is confirmed.
