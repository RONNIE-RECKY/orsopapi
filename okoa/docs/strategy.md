# Okoa — product and business strategy

_Okoa_ is Swahili for "rescue". It is the working name for a roadside-assistance marketplace that connects drivers who
are stuck with verified mechanics, tow operators, fuel stations, spare-parts dealers, tyre services and auto
electricians nearby. Kampala is the launch city; the product is built to expand across Uganda and East Africa.

> Figures in this document (prices, commissions, targets) are planning assumptions to be validated during the pilot,
> not market research results.

## 1. The problem

A breakdown in Kampala today usually goes like this: the driver calls whoever they know, or accepts help from whoever
turns up. They cannot tell whether the mechanic is competent, what a fair price is, or whether the person who offered
a tow is who they say they are. At night, on the Northern Bypass or Entebbe Expressway, that uncertainty is a safety
problem as well as a money one.

Providers have the mirror-image problem. Good garages and tow operators depend on word of mouth, have no way to prove
they are trustworthy to strangers, and lose time to calls that come to nothing.

| Who                | Pain today                                                                 |
| ------------------ | -------------------------------------------------------------------------- |
| Private drivers    | No trusted number to call, unclear prices, unsafe waits, fake "mechanics". |
| Ride-hail & taxi   | Every hour off the road is lost income; need the _nearest_ fix, fast.      |
| Fleets & logistics | No visibility of where vehicles broke down or who is fixing them.          |
| Mechanics          | Demand is word-of-mouth; no way to signal that they are vetted.            |
| Tow operators      | Idle trucks; jobs come through brokers who take a large cut.               |
| Fuel stations      | Miss out on drivers stranded a few kilometres away.                        |
| Parts dealers      | Drivers and mechanics phone around to find a part.                         |

## 2. What we are building

Three products on one platform:

1. **Okoa (driver app, iOS and Android)** — one tap to get a mechanic, a tow truck or fuel delivered to your exact
   location, with the price shown up front; live tracking of the provider; a directory of verified garages, fuel
   stations, tyre services, auto electricians and parts dealers near you; a **shop** to compare and order spare parts
   and book car services (servicing, diagnostics, tyres, bodywork, car wash…) from verified businesses nearby; ratings
   after every job.
2. **Okoa Partner (provider app, iOS and Android)** — quick phone sign-up, guided business profile, document upload
   (camera, gallery or PDF), status of verification, **the partner's own price list**, an online/offline switch, job
   offers with a countdown and the price they will be paid, navigation to the driver, status updates, a **shop
   catalogue and order inbox**, earnings, ratings and **billing** (subscription, fees and payments).
3. **Okoa Console (web, for the verification and operations team)** — verification queue, document review with
   send-back reasons, approve / request changes / reject / suspend decisions with an audit trail, provider directory,
   request and shop-order monitoring, a **live map** of partners and open requests, and **billing** (payments to
   match, partner balances, adjustments).

### Principles

- **Fast under stress.** A stranded driver should be able to ask for help in under 20 seconds with one thumb. Location
  is detected automatically; everything else is optional.
- **Trust is the product.** Nobody receives jobs or appears in the directory until our team has checked their identity,
  licences and premises. The verified badge is earned, never bought.
- **Works on real phones and real networks.** Small bundles, low-end Android first, graceful behaviour on slow or
  dropping connections, SMS for sign-in, phone and WhatsApp for contact.
- **Honest prices.** Where a job can be priced before anyone sees the car — a jump start, a battery, a puncture, a tow,
  fuel — the partner sets the price and the driver sees it before asking. Where it cannot — a breakdown nobody has
  diagnosed yet — the driver sees the call-out fee and the repair is agreed on site. Drivers never pay Okoa a fee.

### Registration ("quick registration")

Both apps sign in with a phone number and a 6-digit SMS code — no passwords, no email. Drivers add a name and go.
Providers then complete a short guided setup: business type, name, location pin, contacts, and documents. They can stop
and resume at any time; the app shows exactly what is still missing.

## 3. How a request works

1. The driver chooses **Mechanic**, **Tow truck** or **Fuel delivery**, confirms the pin and (optionally) the problem,
   vehicle, destination or litres. For a flat battery or tyre they can pick the fix they want (jump start, new battery,
   puncture repair, fit the spare) or "not sure". The app shows the price range from verified partners nearby.
2. The platform offers the job to the nearest verified, online providers of the right type **that have priced that
   job**, in small batches, widening the radius (5 → 10 → 20 → 40 km) if nobody accepts. Each offer is open for 45
   seconds and shows the partner exactly what they will be paid.
3. The first provider to accept gets the job and **their price is locked**; everyone else's offer closes instantly.
4. The driver sees who is coming, the agreed price, their rating and verified badge, can call or WhatsApp them, and
   follows them on the map. The provider sees the driver's live position and gets one-tap navigation.
5. The provider marks _on the way_, _arrived_, _started_ and _completed_. Fixed-price jobs complete at the locked price;
   for a breakdown repair the mechanic enters the total agreed with the driver after diagnosis. The driver pays the
   provider directly and rates the job.
6. If nobody accepts within 10 minutes, the driver is told and shown trusted businesses nearby to call directly.

Problem-specific routing is built in: a flat tyre goes to tyre services first, a flat battery to auto electricians, an
accident to mechanics and tow operators.

### Pricing

| Job                                    | Who sets the price                              | What the driver sees before asking          |
| -------------------------------------- | ----------------------------------------------- | ------------------------------------------- |
| Jump start, new battery fitted         | Each mechanic / auto electrician                | Fixed price range from partners nearby      |
| Puncture repair, fit spare wheel       | Each mechanic / tyre service                    | Fixed price range from partners nearby      |
| Tow                                    | Each tow operator: hook-up fee + rate per km    | Fixed price for the distance to drop-off    |
| Fuel delivery                          | Each station: its own pump price + delivery fee | Fixed price for the litres ordered          |
| Breakdown repair (fault not yet known) | Mechanic's call-out fee; repair agreed on site  | Call-out fee range, "repair agreed on site" |
| Parts and car services in the shop     | Each business, per item                         | The item price, plus delivery if chosen     |

A partner only receives offers for the jobs they have priced. Until partners nearby have priced a job, the app shows
typical Kampala prices instead (call-out UGX 30,000; jump start UGX 25,000; tow UGX 150,000 + UGX 5,000/km; fuel
delivery UGX 15,000 + pump price), and labels them as such.

### The shop

Spare parts dealers, garages, tyre services, auto electricians and stations list what they sell — parts (with brand,
condition, the cars they fit and stock) and services (with typical duration). Drivers search by part, brand or car
model, filter by category, and see the nearest or cheapest first. An order is either collected at the business or
delivered (if the business set a delivery fee and the address is within its service radius). The business accepts or
declines with a reason, marks it ready or out for delivery, then completed; unanswered orders are cancelled after 24
hours. The driver pays the business directly.

## 4. Business model

**Drivers pay nothing to Okoa.** They pay partners directly (cash or mobile money) at the price shown in the app. All
platform revenue comes from partners, who get customers they would not otherwise reach:

| Revenue                    | How it works                                                                                                          |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Monthly subscription       | UGX 50,000 per business per month, after a 30-day free trial that starts when the business is approved.               |
| Service fee on jobs        | 10% of the amount the driver paid, charged when the job is completed. Fuel litres are passed on at cost and excluded. |
| Service fee on shop orders | 5% of the items (delivery fees are excluded), charged when the order is completed.                                    |

All amounts are configuration (`BILLING_*`), so they can change per market without a release. Fees and subscriptions
build up a balance on the partner's account, which they pay by mobile money from the partner app. A balance unpaid 14
days after it falls due pauses the account: the partner goes offline and stops receiving jobs and orders until it is
paid. Their verified listing is not removed, so paying restores them instantly.

**Collecting payments.** Until merchant accounts with MTN MoMo and Airtel Money are in place, partners pay to the
company's merchant code quoting their account reference, tap _I have sent the money_, and the finance team confirms
the payment in the console (`PAYMENTS_DRIVER=manual`). The sandbox driver used in development confirms payments
instantly and is refused in production. A direct mobile money collection API replaces the manual step in Phase 2.

Later revenue lines, once the network is dense: fleet accounts (monthly invoicing, breakdown reports), insurer
roadside-assistance plans, and promoted listings in the shop (clearly labelled, never affecting the verified badge or
dispatch order).

## 5. Go-to-market

**Supply first.** A marketplace with no one to dispatch fails on the first night. Before opening the driver app
publicly we aim for roughly 150 verified providers across Kampala's five divisions, with at least 20 tow trucks and
fuel delivery from stations on the main exits.

- Field agents onboard garages in clusters (Katwe, Kisekka, Ntinda, Nakawa, Bwaise, Kansanga), helping owners
  photograph documents on the spot. The partner app is designed so an agent can complete a profile with the owner in
  ten minutes.
- Partnerships with fuel station networks and tow operators, who gain jobs without changing how they work.
- Partner referral bonuses once payments are live.

**Demand second.**

- Ride-hail and taxi driver associations and boda/taxi SACCOs: they feel downtime most and spread word quickly.
- Car-bond dealers and insurers: install Okoa at the point of sale or bundle it with cover.
- Radio, WhatsApp channels and stickers on partner premises ("Verified on Okoa").
- In-app referrals.

**Expansion.** Entebbe, Mukono and Wakiso next, then the Kampala–Jinja and Kampala–Masaka highways (where tow and fuel
demand is highest and alternatives are fewest), then other East African cities. Phone handling on the server already
accepts any international number; the sign-in screen is fixed to +256 for launch and needs a country picker before
expanding.

## 6. Trust and safety

- **Verification before visibility.** Identity, licences and premises are reviewed by staff using a written policy
  ([verification-policy.md](verification-policy.md)). Tow operators also submit driving permit, logbook, insurance and a
  photo of the truck. Field visits for garages and stations.
- **Masked contact until assignment.** Providers only see a driver's full number once they accept the job.
- **Live location only during a job.** Drivers share location while a provider is assigned; providers share location
  while online or on a job, with a visible indicator.
- **Ratings and complaint handling.** Low ratings and complaints trigger review; suspension takes a provider offline
  immediately and is audited.
- **Emergency guidance.** The driver app points to police (999/112) for accidents and danger; Okoa is not an emergency
  service.
- **Audit trail.** Every staff decision and document review is recorded with who made it and why.

## 7. What success looks like

| Metric                                    | Pilot target (assumption) |
| ----------------------------------------- | ------------------------- |
| Request → accepted (median)               | under 2 minutes           |
| Accepted → arrived (median)               | under 25 minutes in town  |
| Fulfilment rate                           | above 85%                 |
| Provider offer acceptance rate            | above 50%                 |
| Verification turnaround                   | 1 working day             |
| Average job rating                        | 4.5 or higher             |
| Drivers who use Okoa again within 90 days | 40%                       |

## 8. Risks and how we handle them

| Risk                                                  | Mitigation                                                                                                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Not enough providers online at night                  | Night-shift incentives, tow partners on retainers in the pilot, clear fallback to a directory of trusted businesses.                              |
| Providers and drivers taking repeat jobs off-platform | Keep value on-platform: a steady flow of new customers, ratings, receipts and the shop; fees are small next to the job.                           |
| Fake or borrowed documents                            | Cross-checking names across documents, call-back to the owner, field visits, suspension on any mismatch found later.                              |
| Disputes about price                                  | Partner prices shown before the request and locked on acceptance; repairs agreed on site and recorded by the partner; rating + support follow-up. |
| Partners not paying their balance                     | Fees accrue automatically per completed job or order; balances unpaid past the grace period pause the account until paid.                         |
| Low-end phones and costly data                        | Small native bundles, minimal map tiles, SMS sign-in, phone/WhatsApp fallback.                                                                    |
| Personal data protection                              | Comply with Uganda's Data Protection and Privacy Act 2019 (register with PDPO, privacy notice, retention limits, access controls).                |
| Background location rejected by app stores            | Prominent in-app disclosure, location only while online, store declarations prepared in advance (see roadmap).                                    |
