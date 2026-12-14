# Katale: Kampala food market delivery (prototype)

Katale brings Kampala's food markets to people's phones. Buyers order fresh food **by the kilo** from real market stalls, vendors weigh and pack it, and boda riders deliver it.
It sells food only: vegetables, fruits, matooke and tubers, grains and flour, beans and nuts, fish, meat and eggs, and spices.

**The plan, workflow and roadmap are in [STRATEGY.md](STRATEGY.md).**

## Four separate apps

Each group of users gets its own app. Nobody picks a role inside the app.

| Folder | App | For | Main screens |
|--------|-----|-----|--------------|
| `buyer/` | **Katale** | Households, offices | Onboarding, home feed with nearby markets, product page with kg selector and vendor comparison, market and stall pages, basket, checkout (MoMo, Airtel, cash), order tracking with a delivery code |
| `seller/` | **Katale Seller** | Market stall owners | Sign in, today dashboard with open/closed switch and earnings summary, orders (new → packing → done), weigh-and-tick packing list, **inventory** (amount on hand, value at cost, low-stock alerts, received / spoilt / count, history; packing deducts stock), **earnings** (today, 7 days, this month, last month: day-by-day chart, profit breakdown, best sellers, MoMo payouts), add food items |
| `rider/` | **Katale Rider** | Boda boda riders and car drivers | Sign in, online switch, jobs for your vehicle (cars get loads over 40 kg) with pickup, drop-off, weight and heavy-load pay, step-by-step job (go to market → collect each stall's bag → deliver with the 4-digit code), earnings |
| `admin/` | **Katale Admin** | Operations team (web) | Live order board, approvals for stalls and riders, sales by market, vendors, riders, all orders |

`index.html` is a launcher that links to the four apps and shows how one order moves between them.

## Try the full order flow

Serve the folder (for example `python3 -m http.server` inside `katale-app/`) and open `index.html`. Then:

1. **Katale:** pick an item, choose 2 kg, add it to the basket, and check out. Note the 4-digit delivery code.
2. **Katale Seller:** sign in as the stall you bought from, accept the order, tick each item as weighed, and mark it packed.
3. **Katale Rider:** go online, accept the job, tick each stall's bag, start the delivery, and enter the buyer's code.
4. **Katale** now shows the order as delivered, and **Katale Admin** shows it on the board and in sales.

The apps share data through the browser's local storage, so open them as tabs in the **same browser**. They update each other live.

## Code layout

```
katale-app/
  index.html            launcher
  buyer/ seller/ rider/ admin/   one app each
  shared/core.js        catalogue, markets, order rules, data store, shared UI (sheets, toasts, screen transitions)
  shared/base.css       design system: Plus Jakarta Sans, colours, components, motion
  shared/icons.js       line icons
  img/p/  img/m/        product and market photos (Wikimedia Commons, see img/credits.json)
  img/manifest.js       list of photos present; items without a photo fall back to a coloured tile
```

## Design notes

- **Weights:** weighed items sell in 0.5 kg steps, with ½, 1, 2 and 5 kg shortcuts. The kg amount appears on the product page, basket, seller packing list, rider bag check and receipt.
- **Heavy goods:** the basket shows the total weight per market and lets the buyer choose boda or car. On a boda, loads over 20 kg cost UGX 300 per extra kg, and over 40 kg only a car is offered. Sign in to the rider app as *Mugisha Paul* to see car jobs.
- **Motion:** screens slide in and out, sheets rise from the bottom, and the basket badge bounces when you add something. All motion is turned off when the phone's "reduce motion" setting is on.
- **Photos:** real photos of food, many taken in Ugandan markets, from Wikimedia Commons under Creative Commons licences. Every credit is listed in the buyer app (Account) and in `img/credits.json`. Before launch, replace them with our own photos from the pilot markets.
- **Local names:** Luganda names are shown where we are confident of them. Check them with vendors during field research.

## What is simulated

Vendors, prices, distances and orders are **sample data**. Sign-in, payments and SMS are not connected. The next steps for a real product are in STRATEGY.md.
