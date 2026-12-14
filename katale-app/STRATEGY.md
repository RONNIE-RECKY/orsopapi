# Katale: strategy, workflow and roadmap

Katale brings Kampala's food markets to people's phones. Buyers order fresh food by the kilo from real market vendors, and boda riders deliver it the same day.

This document covers four things: **who the product is for**, **how each app works**, **how we build it**, and **what we do next**.

---

## 1. The product is four apps, not one

A vendor should never see a buyer's screens, and a rider should never see a vendor's. Each group downloads its own app, made for its own job.

| App | Who downloads it | Their main job | Platform |
|-----|------------------|----------------|----------|
| **Katale** (buyer) | Households, offices, restaurants | Find fresh food, compare vendors, order by kg, track delivery | Android and iOS (Play Store / App Store) |
| **Katale Seller** (vendor) | Market stall owners | Receive orders, pack them, keep prices and stock current, get paid | Android first (most vendors use Android) |
| **Katale Rider** (driver) | Boda boda riders | Go online, take jobs, collect from stalls, deliver, earn | Android |
| **Katale Admin** (operations) | The Katale team | Approve vendors and riders, watch orders, handle problems | Web dashboard on a laptop |

All four apps talk to **one shared backend**, so an order placed in the buyer app appears straight away in the seller and rider apps.

---

## 2. Core workflow: one order, start to finish

```
BUYER                    SELLER(S)                 RIDER                    BUYER
Picks market  ──▶  New order alert  ──▶  Sees "Ready" job  ──▶  Gets delivery
Chooses kg          Accepts, weighs,      Goes to market,         Shows 4-digit
Pays MoMo           packs, marks ready    collects each stall,    code, rider
                                          rides to buyer          confirms
   placed ─────────▶ packing ──────────▶ ready ─▶ picked up ────▶ delivered
```

Rules that keep the workflow honest:
- **Sold by weight.** Weighed items (tomatoes, potatoes, beans, posho) are sold in **0.5 kg steps**. Bundles, bunches, trays and pieces are sold by count. The buyer always sees "2.5 kg × UGX 3,000 = UGX 7,500" before adding to the basket.
- **One delivery per market.** A basket with food from two markets becomes two deliveries, and the buyer sees both fees before paying.
- **Heavy loads: boda or car.** Every item has a weight (a matooke bunch is about 20 kg, a watermelon about 6 kg), so the basket knows the load per market. The buyer picks the vehicle, and the app suggests the cheaper one that can carry it:

  | Load from one market | Boda boda | Car |
  |---|---|---|
  | Up to 20 kg | Normal distance fee | UGX 7,000 + 2,200 per km (min. 12,000) |
  | 20–40 kg | Distance fee + **UGX 300 per kg over 20 kg** (heavy-load charge) | Same car fee |
  | Over 40 kg | Not offered | Car only |

  Jobs go only to riders with the right vehicle, and the heavy-load charge is shown to the buyer, the rider (who keeps 85% of it) and admin. These numbers are starting guesses to test with riders in the pilot.
- **Stock you can trust.** Each stall's inventory holds the amount on hand. Packing an order takes it off automatically; vendors record deliveries in, spoilt food and stock counts. Buyers can't order more than a stall has, and an item goes "sold out" at zero.
- **Delivery code.** The buyer gives the rider a 4-digit code on arrival. The order is only "delivered" when the code matches. This protects buyers, riders and vendors.
- **Substitution or refund.** If a vendor is out of something, they offer a swap or refund that line. The buyer approves in the app.
- **Food only.** The catalogue is limited to vegetables, fruits, matooke and tubers, grains and flour, beans and nuts, fish, meat, eggs, and spices. Clothes, electronics and household goods are rejected.

---

## 3. Design principles

1. **Real photos of real market food.** Every product has a photo. Over time we replace the library photos with pictures taken at our pilot markets.
2. **Kilograms everywhere.** Price per kg on every card, weight chips (½, 1, 2, 5 kg) on every weighed item, and the weight shown on the basket, the vendor's packing list and the receipt.
3. **Smooth and calm.** Screens slide in and out, sheets rise from the bottom, and the basket reacts when you add to it. Motion is turned off for people who choose reduced motion on their phone.
4. **Readable.** One typeface (Plus Jakarta Sans), large prices, body text of at least 15px, and buttons at least 44px tall.
5. **Works on cheap phones and slow data.** Small images (under 60 KB each), cached catalogue, and lists that still work offline.
6. **Local language.** English first, with Luganda names alongside (matooke, nakati, entula, mukene, kamulali). A full Luganda interface comes in phase 3.

---

## 4. How we build it (engineering workflow)

**Stack (recommended)**
- **Apps:** Flutter, one codebase per app, sharing a `katale_core` package (models, API client, design system).
- **Backend:** Supabase (Postgres, auth, realtime) or Firebase. Realtime matters: order status must update live across all three phone apps.
- **Payments:** MTN MoMo Open API and Airtel Money API for collection, with automatic payouts to vendors and riders.
- **Phone-number login and SMS:** Africa's Talking (one-time code login and order SMS for buyers without data).
- **Maps:** Google Maps or Mapbox for addresses, distance-based fees and live rider tracking.

**Repository layout**
```
katale/
  apps/buyer   apps/seller   apps/rider   apps/admin (web)
  packages/core              # shared models, API, design tokens
  backend/                   # database schema, functions, security rules
  docs/                      # this strategy, designs, decisions
```

**Team workflow**
- Branch per feature, pull request with screenshots, and one reviewer before merging.
- Design in Figma first for any new screen, then build against the shared design system.
- Automated tests for prices, weights, fees and order status changes, because money depends on them.
- Weekly internal release to testers (Play Store internal track). Public release every two weeks once live.
- Product analytics on every step of the order funnel (browse, add to basket, checkout, paid, delivered).

---

## 5. Roadmap

| Phase | When | Goal | Done when |
|-------|------|------|-----------|
| **0. Clickable prototype** | Now | Show the four apps and the full order flow | The demo in this folder works end to end ✔ |
| **1. Field research** | Weeks 1–3 | Talk to 30 vendors and 30 buyers at Nakasero and Owino; record real prices per kg; photograph produce | We know prices, packing habits and how vendors want to be paid |
| **2. MVP build** | Weeks 4–12 | Build buyer, seller and rider apps plus admin on the real backend with MoMo payments | One real order paid, packed and delivered in testing |
| **3. Pilot** | Months 4–5 | One market (Nakasero), 20 vendors, 10 riders, 3 neighbourhoods (Kololo, Nakasero, Bukoto) | 200 orders a week, over 90% delivered within 2 hours |
| **4. Expand** | Months 6–12 | Add Owino, Kalerwe, Nakawa and Ntinda; scheduled deliveries; Luganda interface; restaurant accounts | 5 markets and 2,000 orders a week |

---

## 5b. Vendor tools: earnings and inventory

The seller app is a small business tool, not only an order inbox, because that is what keeps vendors using it on slow days.
- **Earnings:** today, last 7 days, this month and last month, compared with the period before. It shows a day-by-day chart, food sold, commission, money earned, cost of stock sold, spoilt food, estimated profit, best sellers and the Mobile Money payout list.
- **Inventory:** stock on hand per item, its value at cost, and low-stock alerts at a level the vendor sets. The vendor can record **Received** (amount and price paid, which updates the average cost), **Spoilt** and **Count**. A full history of each item is kept.
- Next: an end-of-day summary SMS, a restock list sent to their supplier, and export for SACCO or bank loans.

---

## 6. How Katale makes money

- **Delivery fee** paid by the buyer, based on distance. Most of it goes to the rider.
- **Service fee** of about 5% on the basket.
- **Car deliveries and heavy-load charges** for bulk orders, priced so the driver earns more for the weight.
- **Vendor commission** of 0% during the pilot, then a small percentage once vendors see more sales.
- Later: promoted stalls, and bulk orders for restaurants and schools.

---

## 7. Measuring success

- Orders per week, and the share of buyers who order again within 14 days.
- Time from order to delivery (target: under 2 hours).
- Accuracy: share of orders with no missing or wrong-weight items (target: over 97%).
- Average vendor earnings per week through Katale.
- Rider earnings per hour online.

---

## 8. Risks and how we handle them

| Risk | What we do |
|------|-----------|
| Short weight or poor quality | Delivery code plus photo of the packed bag; buyer rating per order; refunds paid from Katale, then recovered from the vendor |
| Prices change daily | Vendors update prices in seconds in the Seller app; prices go stale after 24 hours unless confirmed |
| Vendors with basic phones | Market agents help them; SMS order alerts; later a USSD menu |
| Rider safety and trust | Rider ID checks, helmets, insurance partners, in-app trip records |
| Cash handling | Push mobile money first; cash on delivery is limited to repeat buyers |

---

## 9. Next actions

1. Visit Nakasero and Owino: interview vendors and photograph their stalls and produce, with permission.
2. Finish the Figma design system based on this prototype.
3. Set up the Flutter monorepo and Supabase project.
4. Apply for MTN MoMo and Airtel Money developer API access (approval takes several weeks, so start early).
5. Recruit the first 20 pilot vendors and 10 riders.
