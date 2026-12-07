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
   location; live tracking of the provider; a directory of verified garages, fuel stations, tyre services, auto
   electricians and parts dealers near you; ratings after every job.
2. **Okoa Partner (provider app, iOS and Android)** — quick phone sign-up, guided business profile, document upload
   (camera, gallery or PDF), status of verification, an online/offline switch, job offers with a countdown, navigation to
   the driver, status updates, earnings and ratings.
3. **Okoa Console (web, for the verification and operations team)** — verification queue, document review with
   send-back reasons, approve / request changes / reject / suspend decisions with an audit trail, provider directory and
   request monitoring.

### Principles

- **Fast under stress.** A stranded driver should be able to ask for help in under 20 seconds with one thumb. Location
  is detected automatically; everything else is optional.
- **Trust is the product.** Nobody receives jobs or appears in the directory until our team has checked their identity,
  licences and premises. The verified badge is earned, never bought.
- **Works on real phones and real networks.** Small bundles, low-end Android first, graceful behaviour on slow or
  dropping connections, SMS for sign-in, phone and WhatsApp for contact.
- **Honest prices.** An estimate is shown before the request is sent; the provider records what was actually paid.

### Registration ("quick registration")

Both apps sign in with a phone number and a 6-digit SMS code — no passwords, no email. Drivers add a name and go.
Providers then complete a short guided setup: business type, name, location pin, contacts, and documents. They can stop
and resume at any time; the app shows exactly what is still missing.

## 3. How a request works

1. The driver chooses **Mechanic**, **Tow truck** or **Fuel delivery**, confirms the pin and (optionally) the problem,
   vehicle, destination or litres. An estimate is shown.
2. The platform offers the job to the nearest verified, online providers of the right type, in small batches, widening
   the radius (5 → 10 → 20 → 40 km) if nobody accepts. Each offer is open for 45 seconds.
3. The first provider to accept gets the job; everyone else's offer closes instantly.
4. The driver sees who is coming, their rating and verified badge, can call or WhatsApp them, and follows them on the
   map. The provider sees the driver's live position and gets one-tap navigation.
5. The provider marks _on the way_, _arrived_, _started_ and _completed_ (with the amount paid). The driver rates the
   job.
6. If nobody accepts within 10 minutes, the driver is told and shown trusted businesses nearby to call directly.

Problem-specific routing is built in: a flat tyre goes to tyre services first, a flat battery to auto electricians, an
accident to mechanics and tow operators.

## 4. Business model

The model is phased so that supply grows before we charge it.

| Phase                  | Revenue                                                                                      | Why                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Pilot (Kampala)        | None. Providers are paid in cash or mobile money directly.                                   | Build verified supply and prove fulfilment times.                       |
| Launch                 | 10–15% service fee on jobs paid in-app (MTN MoMo, Airtel Money, cards).                      | Payments in-app also give receipts, dispute handling and fraud signals. |
| Scale                  | Partner subscriptions (priority dispatch, promoted listing, analytics) for garages/stations. | Recurring revenue from the best providers without paywalling trust.     |
| B2B                    | Fleet accounts (monthly invoicing, breakdown reports) and insurer roadside-assistance plans. | Larger, predictable contracts; insurers already pay for roadside cover. |
| Marketplace extensions | Spare-parts ordering and delivery; fuel delivery margin.                                     | Natural add-ons once the network and logistics exist.                   |

Default price guidance in the app (adjustable per city): mechanic call-out UGX 30,000 including the first 3 km, then
UGX 2,000/km; tow UGX 150,000 base plus UGX 5,000/km; fuel delivery UGX 15,000 plus pump price.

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

| Risk                                                  | Mitigation                                                                                                                         |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Not enough providers online at night                  | Night-shift incentives, tow partners on retainers in the pilot, clear fallback to a directory of trusted businesses.               |
| Providers and drivers taking repeat jobs off-platform | Keep value on-platform: payments protection, receipts, ratings, insurance-backed jobs, subscription perks.                         |
| Fake or borrowed documents                            | Cross-checking names across documents, call-back to the owner, field visits, suspension on any mismatch found later.               |
| Disputes about price                                  | Estimate shown upfront, final amount recorded by the provider, rating + support follow-up; in-app payments in the launch phase.    |
| Low-end phones and costly data                        | Small native bundles, minimal map tiles, SMS sign-in, phone/WhatsApp fallback.                                                     |
| Personal data protection                              | Comply with Uganda's Data Protection and Privacy Act 2019 (register with PDPO, privacy notice, retention limits, access controls). |
| Background location rejected by app stores            | Prominent in-app disclosure, location only while online, store declarations prepared in advance (see roadmap).                     |
