# Orso: charts with an AI analyst

A mobile trading-chart app with a built-in AI analyst ("Quant") that reads the chart on screen and draws on it: liquidity levels, fair value gaps, supply/demand zones, BOS/CHoCH markers, projected scenarios and a full trade plan (entry, stop, targets, R:R, invalidation). It also has user accounts with paid packages, a USD news engine that calls XAUUSD's first-minute direction the moment a release prints, rule-based setups with walk-forward-measured win rates, a volume profile, a watchlist, bar replay with paper trading, price alerts and a choice of Claude models.

```
apps/mobile     React + Vite app (TradingView Lightweight Charts), packaged for iOS/Android with Capacitor
apps/server     Fastify API: accounts + packages + Stripe, market data hub, live price/news WebSocket,
                USD news service, strategy signals, Quant (Claude) streaming endpoint; SQLite storage
packages/core   Shared engine: market structure, sessions, indicators, volume profile, strategy setups,
                walk-forward backtester, news surprise model, paper broker, replay, drawing schema
```

## How Quant works

1. The app sends the bars the trader is looking at (live or replay, up to 400) with the question.
2. The server runs the core structure engine on those bars: swings, BOS/CHoCH, open FVGs, unswept liquidity (including equal highs/lows), Asia/London/New York session highs and lows (New York time, DST-aware), midnight open, previous-day levels and the premium/discount range.
3. Claude gets a compact text description of the bars and the computed structure, so it reasons from facts it can cite and doesn't guess at prices.
4. Claude draws through one strict tool, `draw_on_chart`, whose schema is the same Zod schema the app renders (`packages/core/src/drawings.ts`). The server checks every call before it reaches the phone: the schema, zone bounds, marker times, and stop/target sides for the plan's direction. If a check fails, the error goes back to Claude, which corrects the drawing and calls the tool again.
5. Text, status ("Thinking…", "Drawing on your chart…") and drawings stream to the app over Server-Sent Events. Drawings render through a custom Lightweight Charts primitive that can project scenario paths past the last bar and lays out labels so they don't overlap. **Undo** removes the latest analysis.

On top of the chart itself, Quant's context depends on the package:

| Context | Free | Pro | Elite |
|---|---|---|---|
| Volume profile of the chart (POC, value area, HVN/LVN) | ✓ | ✓ | ✓ |
| Upcoming and recent USD releases | ✓ | ✓ | ✓ |
| Top-down read of 1D, 4H, 1H, 15m, 5m, 1m (bias, structure, liquidity, POC/VA per timeframe) | | ✓ | ✓ |
| Active setups with their measured win rate, expectancy and profit factor on this symbol/timeframe | | ✓ | ✓ |
| The live XAUUSD news call for a release in progress | | ✓ | ✓ |

The system prompt makes Quant work like a prop-desk trader: top-down, location before signals, only A-grade setups with at least 2R, and "no trade" is an acceptable answer. Replay sessions get no live multi-timeframe or news context, so a replay can't see the future.

Claude details: adaptive thinking, configurable effort (default `high`), a cached system prompt, server-side refusal fallbacks (`fallbacks: "default"`), and model choice in the app (Claude Opus 5.5 default, Sonnet 5.5, Haiku 5.5, Fable 5.2).

## Win rates: how they are measured

There is no way to guarantee a win rate, and the app never claims one. Instead every number is measured:

- `packages/core/src/strategies.ts` detects four setups: liquidity sweep reversal, trend pullback to value, value-area reversion, and breakout-retest. Each gets a 0-100 confluence score (higher-timeframe alignment, relative volume, London/NY session, entry at POC/VAH/VAL/HVN, R:R).
- `packages/core/src/backtest.ts` walks forward through history bar by bar with no lookahead (tested): a setup must trigger within 8 bars, stop-first when one bar touches both stop and target, 0.05R costs per trade. It reports win rate, expectancy (R), profit factor and max drawdown per setup.
- The server runs it on 1,500 bars per symbol/timeframe (cached 15 minutes). The chart's **signal pill** shows the best current setup with its measured stats, or "No A-grade setup · stand aside".

Win rate alone is misleading: a 35% win rate at 3R is profitable, and a 70% win rate at 0.5R is not. Look at expectancy and profit factor. On simulated data (a random walk) the stats correctly come out at no edge.

## USD news and the XAUUSD first-minute call

- **Calendar.** `apps/server/src/news/` keeps the week's USD events in SQLite. With `FMP_API_KEY` it polls every second from the scheduled time until the actual appears, so the call lands within about a second of the release. Without FMP it uses the Forex Factory weekly feed, which has schedule and forecasts but no actuals (so no live calls).
- **The call.** `packages/core/src/news.ts` knows 21 USD releases (NFP, CPI, core PCE, FOMC rate, GDP, ISM, claims, JOLTS and more), which direction of surprise is USD-positive, and a typical surprise size for each. Surprise z = (actual − forecast) / typical surprise. USD-positive surprises call gold down and vice versa. Prints near forecast still get a BUY or SELL, marked low confidence: the side comes from fading a run-up of 1.5+ ATR into the release, else a tiny surprise, else the 15m trend, else the change vs the previous print. The context is frozen at release so a call never changes afterwards.
- **Calibration.** About 16 minutes after each release, the server measures how XAUUSD actually moved at 1, 5 and 15 minutes. Once an event has 8 or more measured releases, calls use the measured hit rate and the average move per unit of surprise, and show how often the first minute reversed by minute 15. Until then calls are labelled "prior". To start with history, backfill: `POST /api/admin/news/backfill {"from": <unix>, "to": <unix>}` with `Authorization: Bearer $ADMIN_TOKEN` (needs a calendar with actuals and 1-minute gold history).
- **Delivery.** Releases are pushed to every connected app over the price WebSocket. The News tab shows countdowns, actual/forecast/previous, the call and (Elite) a scenario playbook before the release. The app sends a notification for high-impact prints.

Calls are probabilities. Spreads widen at release, fills slip, and the first minute often whipsaws.

## Accounts and packages

- Email and password sign-up (scrypt hashes). Sessions are random tokens stored hashed and expire after 30 days. Everything under `/api` except health, plans, register, login and the Stripe webhook needs a session.
- Packages are defined in `apps/server/src/auth/plans.ts`: **Free** ($0: 5 Quant/day on Haiku and Sonnet, charts, volume profile, calendar), **Pro** ($29: 100/day including Opus, multi-timeframe, signals, live news calls), **Elite** ($79: 500/day including Fable, news scenario playbooks, on-demand backtests). Limits are enforced on the server: locked features return 402, and the daily Quant limit returns 429.
- **Stripe.** Create two recurring prices, set `STRIPE_SECRET_KEY`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_ELITE`, then add a webhook endpoint `https://<api>/api/billing/webhook` for `checkout.session.completed`, `customer.subscription.updated` and `customer.subscription.deleted`, and put its signing secret in `STRIPE_WEBHOOK_SECRET`. The webhook is the only place a plan changes.
- **App stores.** Apple and Google require in-app purchase for digital subscriptions bought inside iOS/Android apps. Before shipping the native apps, either add StoreKit/Play Billing (e.g. via RevenueCat) and call the same `setPlan` from their server notifications, or sell packages on the web only.
- Support: `POST /api/admin/users/plan {"email","plan"}` with the admin token.

## Running locally

Requirements: Node 22+, pnpm 10 (`corepack enable`).

```bash
pnpm install
cp .env.example .env        # fill in what you need

# Terminal 1: API (simulated data needs no market-data keys)
cd apps/server
ant auth login              # or set ANTHROPIC_API_KEY
MARKET_DATA=simulated pnpm dev

# Terminal 2: app at http://localhost:5173 (proxies /api to :8787)
cd apps/mobile && pnpm dev
```

Open the app in a phone-sized browser window, or from your phone on the same network at `http://<your-ip>:5173`.

Checks: `pnpm test` (42 tests across core, server and app) and `pnpm typecheck`.

With `MARKET_DATA=simulated` the calendar is simulated too, including a demo NFP that "releases" two minutes after the server starts, so you can watch a live call arrive in the News tab.

## Market data

| Asset | Provider | Notes |
|---|---|---|
| Crypto (BTC, ETH, SOL, XRP, BNB) | Binance public REST + WebSocket | No key. Binance is geo-restricted in some regions; swap the provider if so. |
| Gold, silver, forex | OANDA v20 (preferred) | Set `OANDA_API_TOKEN` and `OANDA_ACCOUNT_ID` (`OANDA_ENV=practice` or `live`). Streaming tick prices (mid of bid/ask) and M1-D candles. |
| Gold, silver, forex (fallback) | Twelve Data | Set `TWELVEDATA_API_KEY`. Uses their WebSocket price stream (a paid tier); falls back to 5-second polling if the plan doesn't include it. |
| Anything without a configured provider | Simulated | Deterministic synthetic market with session-dependent volatility. Marked "SIM" in the app. |

**Latency.** Ticks are forwarded as soon as they arrive (crypto throttled to 10 per second per symbol) and carry the provider's timestamp. The chart's badge shows the delay from that timestamp to the phone ("Live · 180ms"), corrected for clock offset, and warns when ticks stop. When the WebSocket reconnects, the app refetches recent bars so nothing is missed. How close to zero the delay gets depends on the feed: exchange WebSockets and OANDA's stream are typically well under a second; free REST polling is not.

Add a provider by implementing `MarketDataProvider` (`apps/server/src/providers/types.ts`) and listing symbols in `apps/server/src/symbols.ts`.

## Building the mobile apps

The Capacitor 9 CLI needs **Node 24+**, plus Xcode for iOS and Android Studio for Android.

```bash
cd apps/mobile
npx cap add ios            # once
npx cap add android        # once
pnpm cap:sync              # build web assets and copy them into the native projects
pnpm cap:ios               # open in Xcode
pnpm cap:android           # open in Android Studio
```

In the app, set the server URL under **Server settings** on the sign-in screen (or **Menu → Server**). Add `capacitor://localhost` (iOS) and `https://localhost` (Android) to `CORS_ORIGINS`.

## Deploying the API

```bash
docker build -t orso-api .
docker run -p 8787:8787 --env-file .env orso-api
```

The image bundles the server with esbuild and installs only production dependencies. Mount a volume at `/app/data` so the SQLite database (users, sessions, news history) survives redeploys, e.g. `-v orso-data:/app/data`. Run a single instance, or move storage to Postgres before scaling out. It runs anywhere Docker runs (Fly.io, Render, Cloud Run, ECS). SSE responses send `X-Accel-Buffering: no`, but if you put the API behind your own nginx, also turn off proxy buffering for `/api/quant/chat`.

## Before a public launch

This codebase is production-quality, but these pieces are intentionally left for you to decide:

- **Verify the data connectors against live accounts.** The OANDA, Twelve Data WebSocket, FMP calendar and Forex Factory parsers were written to those providers' documented formats but haven't been run against live endpoints from this codebase yet. Test each with real keys before launch.
- **Sign in with Apple/Google, password reset and email verification.** Accounts are email + password only today.
- **In-app purchase** for the native apps (see Accounts and packages).
- **Server-side alerts.** Alerts currently fire while the app is open (with a native notification and haptics). Background alerts need a server job plus APNs/FCM push.
- **Persistence.** Settings, watchlist, alerts, chats and drawings persist on the device. The live paper account resets when the app restarts. Store it server-side if you want history and leaderboards.
- **Broker execution.** Trading is paper-only. Real orders mean integrating a broker API (e.g. Tradovate, Alpaca, OANDA) and the compliance that comes with it.
- **Market data licensing.** Free-tier feeds generally prohibit redistribution in a commercial app. License data before launch.
- **Store review.** Keep the "not financial advice" messaging. Apple and Google both scrutinize trading apps.
