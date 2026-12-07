# Orso: charts with an AI analyst

A mobile trading-chart app with a built-in AI analyst ("Quant") that reads the chart on screen and draws on it: liquidity levels, fair value gaps, supply/demand zones, BOS/CHoCH markers, projected scenarios and a full trade plan (entry, stop, targets, R:R, invalidation). It also has a watchlist, bar replay with paper trading, price alerts and a choice of Claude models.

```
apps/mobile     React + Vite app (TradingView Lightweight Charts), packaged for iOS/Android with Capacitor
apps/server     Fastify API: market data hub, live price WebSocket, Quant (Claude) streaming endpoint
packages/core   Shared engine: market structure, sessions, indicators, paper broker, replay, drawing schema
```

## How Quant works

1. The app sends the bars the trader is looking at (live or replay, up to 400) with the question.
2. The server runs the core structure engine on those bars: swings, BOS/CHoCH, open FVGs, unswept liquidity (including equal highs/lows), Asia/London/New York session highs and lows (New York time, DST-aware), midnight open, previous-day levels and the premium/discount range.
3. Claude gets a compact text description of the bars and the computed structure, so it reasons from facts it can cite and doesn't guess at prices.
4. Claude draws through one strict tool, `draw_on_chart`, whose schema is the same Zod schema the app renders (`packages/core/src/drawings.ts`). The server checks every call before it reaches the phone: the schema, zone bounds, marker times, and stop/target sides for the plan's direction. If a check fails, the error goes back to Claude, which corrects the drawing and calls the tool again.
5. Text, status ("Thinking…", "Drawing on your chart…") and drawings stream to the app over Server-Sent Events. Drawings render through a custom Lightweight Charts primitive that can project scenario paths past the last bar and lays out labels so they don't overlap. **Undo** removes the latest analysis.

Claude details: adaptive thinking, configurable effort (default `high`), a cached system prompt, server-side refusal fallbacks (`fallbacks: "default"`), and model choice in the app (Claude Opus 5.5 default, Sonnet 5.5, Haiku 5.5, Fable 5.2).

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

Checks: `pnpm test` (29 tests across core, server and app) and `pnpm typecheck`.

## Market data

| Asset | Provider | Notes |
|---|---|---|
| Crypto (BTC, ETH, SOL, XRP, BNB) | Binance public REST + WebSocket | No key. Binance is geo-restricted in some regions; swap the provider if so. |
| Gold, silver, forex | Twelve Data | Set `TWELVEDATA_API_KEY`. Live prices are polled every 5s (their streaming API is a paid tier). |
| Anything without a configured provider | Simulated | Deterministic synthetic market with session-dependent volatility. Marked "SIM" in the app. |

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

In the app, set **Menu → Server URL** to your deployed API (and the access token if you set `API_TOKEN`). Add `capacitor://localhost` (iOS) and `https://localhost` (Android) to `CORS_ORIGINS`.

## Deploying the API

```bash
docker build -t orso-api .
docker run -p 8787:8787 --env-file .env orso-api
```

The image bundles the server with esbuild and installs only production dependencies. It runs anywhere Docker runs (Fly.io, Render, Cloud Run, ECS). SSE responses send `X-Accel-Buffering: no`, but if you put the API behind your own nginx, also turn off proxy buffering for `/api/quant/chat`.

## Before a public launch

This codebase is production-quality, but these pieces are intentionally left for you to decide:

- **User accounts.** `API_TOKEN` is one shared secret, which isn't real auth for a public app. Add per-user auth (e.g. Sign in with Apple/Google with JWTs) and rate-limit Quant per user, not per IP. Each Quant turn costs real API tokens.
- **Server-side alerts.** Alerts currently fire while the app is open (with a native notification and haptics). Background alerts need a server job plus APNs/FCM push.
- **Persistence.** Settings, watchlist, alerts, chats and drawings persist on the device. The live paper account resets when the app restarts. Store it server-side if you want history and leaderboards.
- **Broker execution.** Trading is paper-only. Real orders mean integrating a broker API (e.g. Tradovate, Alpaca, OANDA) and the compliance that comes with it.
- **Market data licensing.** Free-tier feeds generally prohibit redistribution in a commercial app. License data before launch.
- **Store review.** Keep the "not financial advice" messaging. Apple and Google both scrutinize trading apps.
