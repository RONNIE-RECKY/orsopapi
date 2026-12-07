import type { Candle, UnixSeconds } from "./types";

export type Side = "buy" | "sell";
export type OrderType = "market" | "limit" | "stop";

export interface OrderRequest {
  symbol: string;
  side: Side;
  type: OrderType;
  /** Quantity in base units (e.g. BTC, ounces). */
  quantity: number;
  /** Required for limit/stop orders. */
  price?: number;
  stopLoss?: number;
  takeProfit?: number;
}

export interface Order extends OrderRequest {
  id: string;
  createdAt: UnixSeconds;
  status: "working" | "filled" | "cancelled";
}

export interface Position {
  symbol: string;
  /** Positive = long, negative = short. */
  quantity: number;
  avgPrice: number;
  stopLoss?: number;
  takeProfit?: number;
  openedAt: UnixSeconds;
}

export interface Fill {
  orderId: string;
  symbol: string;
  side: Side;
  quantity: number;
  price: number;
  fee: number;
  time: UnixSeconds;
  reason: "market" | "limit" | "stop" | "stop_loss" | "take_profit" | "close";
  /** Realized P&L from the part of the fill that reduced a position. */
  realizedPnl: number;
}

export interface BrokerOptions {
  startingBalance?: number;
  /** Fee in basis points of notional per fill. */
  feeBps?: number;
  /** Slippage in basis points applied against the trader on market/stop fills. */
  slippageBps?: number;
}

export interface AccountSnapshot {
  balance: number;
  equity: number;
  unrealizedPnl: number;
  realizedPnl: number;
  positions: Position[];
  orders: Order[];
}

/**
 * Deterministic paper-trading broker. Feed it bars (replay) or price ticks (live)
 * and it fills working orders and bracket exits. When a bar touches both the stop
 * and the target, the stop is assumed to fill first (conservative).
 */
export class PaperBroker {
  private balance: number;
  private realized = 0;
  private readonly feeBps: number;
  private readonly slippageBps: number;
  private readonly positions = new Map<string, Position>();
  private readonly orders: Order[] = [];
  private readonly lastPrice = new Map<string, number>();
  readonly fills: Fill[] = [];
  private seq = 0;
  private now: UnixSeconds = 0;

  constructor(opts: BrokerOptions = {}) {
    this.balance = opts.startingBalance ?? 10_000;
    this.feeBps = opts.feeBps ?? 0;
    this.slippageBps = opts.slippageBps ?? 0;
  }

  /** Place an order. Market orders fill immediately at the last known price. */
  placeOrder(req: OrderRequest): Order {
    if (!(req.quantity > 0)) throw new Error("quantity must be positive");
    if (req.type !== "market" && !(req.price && req.price > 0)) {
      throw new Error(`${req.type} order requires a price`);
    }
    const order: Order = { ...req, id: `o${++this.seq}`, createdAt: this.now, status: "working" };
    if (req.type === "market") {
      const px = this.lastPrice.get(req.symbol);
      if (px === undefined) throw new Error(`no price for ${req.symbol} yet`);
      this.fill(order, this.slip(px, req.side), "market");
    } else {
      this.orders.push(order);
    }
    return order;
  }

  cancelOrder(id: string): boolean {
    const o = this.orders.find((x) => x.id === id && x.status === "working");
    if (!o) return false;
    o.status = "cancelled";
    return true;
  }

  /** Flatten a position at the last price. */
  closePosition(symbol: string): Fill | undefined {
    const pos = this.positions.get(symbol);
    const px = this.lastPrice.get(symbol);
    if (!pos || px === undefined) return undefined;
    const side: Side = pos.quantity > 0 ? "sell" : "buy";
    const order: Order = {
      id: `o${++this.seq}`,
      symbol,
      side,
      type: "market",
      quantity: Math.abs(pos.quantity),
      createdAt: this.now,
      status: "working",
    };
    return this.fill(order, this.slip(px, side), "close");
  }

  /** Update the bracket of an open position. */
  setBracket(symbol: string, stopLoss?: number, takeProfit?: number): void {
    const pos = this.positions.get(symbol);
    if (!pos) throw new Error(`no position in ${symbol}`);
    pos.stopLoss = stopLoss;
    pos.takeProfit = takeProfit;
  }

  /** Price tick (live mode). */
  onPrice(symbol: string, price: number, time: UnixSeconds): Fill[] {
    return this.onBar(symbol, { time, open: price, high: price, low: price, close: price, volume: 0 });
  }

  /** New or updated bar (replay or live). Processes orders and brackets, returns new fills. */
  onBar(symbol: string, bar: Candle): Fill[] {
    this.now = Math.max(this.now, bar.time);
    const before = this.fills.length;

    for (const o of this.orders) {
      if (o.status !== "working" || o.symbol !== symbol || o.price === undefined) continue;
      const px = o.price;
      if (o.type === "limit") {
        const hit = o.side === "buy" ? bar.low <= px : bar.high >= px;
        // Gap through the limit fills at the better open price.
        if (hit) this.fill(o, o.side === "buy" ? Math.min(px, bar.open) : Math.max(px, bar.open), "limit");
      } else if (o.type === "stop") {
        const hit = o.side === "buy" ? bar.high >= px : bar.low <= px;
        const raw = o.side === "buy" ? Math.max(px, bar.open) : Math.min(px, bar.open);
        if (hit) this.fill(o, this.slip(raw, o.side), "stop");
      }
    }

    const pos = this.positions.get(symbol);
    if (pos && (pos.stopLoss !== undefined || pos.takeProfit !== undefined)) {
      const long = pos.quantity > 0;
      const side: Side = long ? "sell" : "buy";
      const sl = pos.stopLoss;
      const tp = pos.takeProfit;
      const slHit = sl !== undefined && (long ? bar.low <= sl : bar.high >= sl);
      const tpHit = tp !== undefined && (long ? bar.high >= tp : bar.low <= tp);
      const exit = (price: number, reason: Fill["reason"]) => {
        const order: Order = {
          id: `o${++this.seq}`,
          symbol,
          side,
          type: reason === "stop_loss" ? "stop" : "limit",
          quantity: Math.abs(pos.quantity),
          createdAt: bar.time,
          status: "working",
        };
        this.fill(order, price, reason);
      };
      if (slHit) {
        const raw = long ? Math.min(sl!, bar.open) : Math.max(sl!, bar.open);
        exit(this.slip(raw, side), "stop_loss");
      } else if (tpHit) {
        exit(long ? Math.max(tp!, bar.open) : Math.min(tp!, bar.open), "take_profit");
      }
    }

    this.lastPrice.set(symbol, bar.close);
    return this.fills.slice(before);
  }

  snapshot(): AccountSnapshot {
    let unrealized = 0;
    for (const p of this.positions.values()) {
      const px = this.lastPrice.get(p.symbol) ?? p.avgPrice;
      unrealized += (px - p.avgPrice) * p.quantity;
    }
    return {
      balance: this.balance,
      equity: this.balance + unrealized,
      unrealizedPnl: unrealized,
      realizedPnl: this.realized,
      positions: [...this.positions.values()].map((p) => ({ ...p })),
      orders: this.orders.filter((o) => o.status === "working").map((o) => ({ ...o })),
    };
  }

  position(symbol: string): Position | undefined {
    const p = this.positions.get(symbol);
    return p ? { ...p } : undefined;
  }

  private slip(price: number, side: Side): number {
    const s = (price * this.slippageBps) / 10_000;
    return side === "buy" ? price + s : price - s;
  }

  private fill(order: Order, price: number, reason: Fill["reason"]): Fill {
    order.status = "filled";
    const signed = order.side === "buy" ? order.quantity : -order.quantity;
    const fee = (Math.abs(signed) * price * this.feeBps) / 10_000;
    const pos = this.positions.get(order.symbol);
    let realizedPnl = 0;

    if (!pos) {
      this.positions.set(order.symbol, {
        symbol: order.symbol,
        quantity: signed,
        avgPrice: price,
        stopLoss: order.stopLoss,
        takeProfit: order.takeProfit,
        openedAt: this.now,
      });
    } else if (Math.sign(pos.quantity) === Math.sign(signed)) {
      const qty = pos.quantity + signed;
      pos.avgPrice = (pos.avgPrice * pos.quantity + price * signed) / qty;
      pos.quantity = qty;
      if (order.stopLoss !== undefined) pos.stopLoss = order.stopLoss;
      if (order.takeProfit !== undefined) pos.takeProfit = order.takeProfit;
    } else {
      const closing = Math.min(Math.abs(signed), Math.abs(pos.quantity));
      realizedPnl = (price - pos.avgPrice) * closing * Math.sign(pos.quantity);
      const remaining = pos.quantity + signed;
      if (Math.abs(remaining) < 1e-12) {
        this.positions.delete(order.symbol);
      } else if (Math.sign(remaining) === Math.sign(pos.quantity)) {
        pos.quantity = remaining;
      } else {
        // Flipped through zero: the remainder opens a new position at the fill price.
        this.positions.set(order.symbol, {
          symbol: order.symbol,
          quantity: remaining,
          avgPrice: price,
          stopLoss: order.stopLoss,
          takeProfit: order.takeProfit,
          openedAt: this.now,
        });
      }
    }

    this.realized += realizedPnl;
    this.balance += realizedPnl - fee;
    const fill: Fill = {
      orderId: order.id,
      symbol: order.symbol,
      side: order.side,
      quantity: order.quantity,
      price,
      fee,
      time: this.now,
      reason,
      realizedPnl,
    };
    this.fills.push(fill);
    return fill;
  }
}

/** Convert a notional amount in quote currency to base quantity. */
export function quantityForNotional(notional: number, price: number): number {
  return price > 0 ? notional / price : 0;
}
