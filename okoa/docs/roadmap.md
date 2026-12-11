# Delivery plan and roadmap

## Where we are (foundation — done)

| Area        | Status                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Driver app  | Phone sign-in, home map, mechanic / tow / fuel requests with partner prices shown up front (fixed jobs) or the call-out fee (repairs), live tracking, call & WhatsApp, rating, history, vehicles, trusted-places directory with prices and directions, parts and car-services shop with ordering and order tracking.                                                                     |
| Partner app | Phone sign-in, guided business setup, map pin, services, price list, document upload (camera, gallery, PDF), verification status with reasons, online switch, job offers with countdown and the price to be paid, live job screen with navigation and status steps, earnings, background location, shop catalogue with photos and stock, order inbox, billing with mobile money payment. |
| Console     | Staff sign-in, overview, verification queue, document review with send-back reasons, approve / request changes / reject / suspend / reinstate, audit history, providers, requests and shop orders, live map, billing (payments to match, partner balances, adjustments).                                                                                                                 |
| API         | Auth (JWT with pinned algorithm, issuer and audience), partner onboarding, partner pricing and quotes, dispatch with batching and radius widening, shop and orders, billing ledger with subscriptions, fees and overdue pausing, realtime updates, push, storage, admin endpoints. 38 integration tests + 39 unit tests.                                                                 |
| Engineering | Monorepo, shared domain package, CI (format, typecheck, tests, builds), local Postgres/PostGIS via Docker.                                                                                                                                                                                                                                                                               |

## Phase 1 — Pilot readiness (weeks 1–6)

Goal: the apps run on real phones, on real infrastructure, for an internal team and the first partners.

**Accounts and keys**

- [ ] Company domain, Apple Developer account (organisation), Google Play Console account, Expo/EAS organisation.
- [ ] Google Maps SDK key for Android (restricted to `africa.okoa.driver` and `africa.okoa.partner` signatures).
- [ ] Africa's Talking account with an approved sender ID; top-up and alerting on low balance.
- [ ] S3-compatible bucket (private) in a nearby region, with lifecycle rules for abandoned uploads.
- [ ] Production Postgres 16 with PostGIS (managed), daily backups and point-in-time recovery.

**Engineering**

- [ ] Staging and production deployments of the API (container image, health checks, `MIGRATE_ON_BOOT` or a release
      step for migrations) and the console (static hosting behind the company domain).
- [ ] Socket.IO Redis adapter so the API can run on more than one instance.
- [ ] Error tracking and logs (e.g. Sentry for apps and API; structured logs are already emitted).
- [ ] EAS `preview` builds for both apps; install on a range of devices, including low-end Android (2 GB RAM) and an
      older iPhone. Test background location on Android 10–15 and iOS 16+.
- [x] In-app disclosure in the partner app before the system asks for "Allow all the time" location.
- [ ] Google Play background-location declaration and demo video; Android 14 foreground-service type declaration
      (iOS usage strings are already in `app.config.ts`).
- [ ] Privacy policy and terms pages (driver and partner versions); account deletion inside both apps (required by
      both stores).
- [ ] Console: staff management screen (create reviewers, reset passwords) and two-factor sign-in for staff.

**Operations**

- [ ] Verification team trained on [verification-policy.md](verification-policy.md); review SLA of one working day.
- [ ] Support WhatsApp line and phone number configured (`EXPO_PUBLIC_SUPPORT_PHONE`).
- [ ] Register with Uganda's Personal Data Protection Office.

**Exit criteria:** 30+ verified partners in two divisions; internal testers complete 50 test jobs with median
accept time under 2 minutes; no crash-free-session rate below 99.5%.

## Phase 2 — Kampala beta (weeks 7–14)

Goal: real drivers, real breakdowns, limited marketing.

- [ ] Field onboarding drive to 150 verified partners across all five divisions, including 20+ tow trucks.
- [ ] Partner billing through the MTN MoMo and Airtel Money collection APIs (replacing manual matching), receipts and
      monthly statements.
- [ ] In-app chat between driver and provider (calls and WhatsApp already work).
- [ ] Driver photo of the problem attached to a request; the mechanic sends the repair quote in the app after
      diagnosis and the driver accepts it there.
- [ ] Provider earnings statements and weekly payout history.
- [ ] Console: request detail page, manual re-dispatch, complaint handling and refunds, partner notes.
- [ ] Analytics dashboards for the metrics in the strategy document.
- [ ] App Store and Google Play public release of both apps.

**Exit criteria:** fulfilment rate above 85% during the day and 70% at night; average rating 4.5+; 40% of drivers
who had a breakdown use Okoa again within 90 days.

## Phase 3 — Growth (months 4–9)

- [ ] Expansion to Entebbe, Mukono, Wakiso, then the Jinja and Masaka highways (night tow coverage).
- [ ] Fleet accounts: multiple vehicles and drivers, monthly invoices, breakdown reports.
- [ ] Insurer partnerships: roadside assistance as part of motor cover, with claims hand-off for accidents.
- [ ] Shop: "find me this part" requests that dealers quote on, multi-item baskets, delivery by boda partners.
- [ ] Partner plans beyond the base subscription (promoted shop listings, analytics), never affecting verification or
      dispatch order.
- [ ] Country picker and localisation (Luganda, Swahili) ahead of regional expansion.

## Team

| Role                            | Phase 1 | Phase 2 | Notes                                                  |
| ------------------------------- | ------- | ------- | ------------------------------------------------------ |
| Product lead / founder          | 1       | 1       | Owns priorities, partnerships, pricing.                |
| Mobile engineers (React Native) | 1       | 2       | Both apps share one kit; same people can work on both. |
| Backend engineer                | 1       | 1–2     | API, dispatch, payments integration.                   |
| Product designer                | 0.5     | 1       | Field research with drivers and mechanics.             |
| QA (manual + device lab)        | 0.5     | 1       | Device coverage matters more than test count here.     |
| Verification officers           | 2       | 4       | Desk review plus field visits.                         |
| Field partner agents            | 3       | 6       | Onboard garages, stations and tow operators in person. |
| Support (WhatsApp/phone)        | 1       | 3       | Night cover from Phase 2.                              |

## Launch checklist (per store release)

- [ ] Version bumped (EAS remote versioning is enabled), release notes written.
- [ ] Production API URL baked in via EAS profile; staging builds point at staging.
- [ ] Maps key, push credentials (APNs key, FCM) uploaded to EAS.
- [ ] Smoke test on physical devices: sign-in, request, offer, accept, live tracking, complete, rate.
- [ ] Partner flow: new sign-up through approval and first job, on Android with the app in the background.
- [ ] Monitoring dashboards and alert routes checked; on-call rota for launch week.
- [ ] Support team briefed; known issues documented.

## How to run the project

See the [README](../README.md) for local setup, scripts and configuration.
