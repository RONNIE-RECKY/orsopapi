# Katale: Kampala food market delivery (prototype)

Katale connects buyers with food vendors in Kampala's markets and gets their orders delivered by boda riders.
It sells **food only**: vegetables, fruits, matooke and tubers, grains and flour, beans and nuts, fish, meat and eggs, and spices.
Clothes, electronics and household goods are blocked.

Open `index.html` in any browser. It needs no build step and no server.

## The four sides

| Side | What they can do |
|------|------------------|
| **Buyer** | Choose a delivery area, see the markets nearest to them (or pick any market), browse food by category or search, and compare every vendor selling the same item (cheapest, nearest, best rated). They fill a basket, check out with MTN Mobile Money, Airtel Money or cash on delivery, and track the order. |
| **Vendor** | See incoming orders and mark them packed. Manage the stall: edit prices, mark items in or out of stock, and remove items. Add food items (non-food names are refused). Register a new stall for approval. |
| **Rider** | See packed orders ready for pickup, take a job, mark it picked up and delivered, and track earnings. |
| **Admin** | View an overview of orders, sales by market and active vendors. Approve or reject new stalls, suspend vendors, and see all orders. |

Order flow: **Placed → Packing → Ready for pickup → On the way → Delivered**.
A basket with food from several markets is split into one delivery per market.

## Markets included

Nakasero, Owino (St. Balikuddembe), Kalerwe, Nakawa, Bugolobi, Wandegeya, Kasubi, Ntinda and Nateete.
Each market has six sample stalls: greens, fruits, matooke and tubers, grains and beans, fish and eggs, and a mixed fresh corner.

## Notes

- All vendors, prices, distances and orders are **sample data**. Distances are approximate road distances, and the delivery fee is calculated from them.
- Data is saved in the browser's localStorage, so all four sides share it on one device. That is how you can demo a full order.
- Payments are simulated.

## Next steps to go live

1. Add a backend (for example Firebase, Supabase or Django with PostgreSQL) for shared accounts, stalls and orders.
2. Add phone-number login with SMS one-time codes for buyers, vendors and riders.
3. Connect MTN MoMo and Airtel Money payment APIs, plus vendor payouts.
4. Use GPS for "near me" and live rider tracking on a map.
5. Package it as an Android app (Flutter, or a PWA wrapper).
