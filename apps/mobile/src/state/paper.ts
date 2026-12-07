import { PaperBroker, type AccountSnapshot, type Candle, type Fill, type OrderRequest } from "@orso/core";
import { useEffect, useSyncExternalStore } from "react";
import { useServices } from "../api/services";

/**
 * Observable wrapper around a PaperBroker so React can render its snapshot.
 * One instance serves live paper trading; replay sessions create their own.
 */
export class PaperAccount {
  private broker: PaperBroker;
  private snap: AccountSnapshot;
  private readonly listeners = new Set<() => void>();
  readonly fills: Fill[] = [];

  constructor(private readonly startingBalance = 10_000) {
    this.broker = new PaperBroker({ startingBalance, feeBps: 2, slippageBps: 1 });
    this.snap = this.broker.snapshot();
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };

  getSnapshot = () => this.snap;

  private changed(newFills: Fill[] = []) {
    this.fills.push(...newFills);
    this.snap = this.broker.snapshot();
    for (const l of this.listeners) l();
  }

  onBar(symbol: string, bar: Candle): Fill[] {
    const fills = this.broker.onBar(symbol, bar);
    this.changed(fills);
    return fills;
  }

  onPrice(symbol: string, price: number, time: number): Fill[] {
    const fills = this.broker.onPrice(symbol, price, time);
    this.changed(fills);
    return fills;
  }

  place(req: OrderRequest): Fill[] {
    const before = this.broker.fills.length;
    this.broker.placeOrder(req);
    const fills = this.broker.fills.slice(before);
    this.changed(fills);
    return fills;
  }

  cancel(id: string) {
    this.broker.cancelOrder(id);
    this.changed();
  }

  close(symbol: string): Fill | undefined {
    const f = this.broker.closePosition(symbol);
    this.changed(f ? [f] : []);
    return f;
  }

  reset() {
    this.broker = new PaperBroker({ startingBalance: this.startingBalance, feeBps: 2, slippageBps: 1 });
    this.fills.length = 0;
    this.changed();
  }
}

export const liveAccount = new PaperAccount();

export function useAccount(account: PaperAccount): AccountSnapshot {
  return useSyncExternalStore(account.subscribe, account.getSnapshot);
}

/** Keeps the live paper account marked to market for every symbol it holds or has orders in. */
export function useLivePaperFeed(): void {
  const snap = useAccount(liveAccount);
  const { stream } = useServices();
  const symbols = [...new Set([...snap.positions.map((p) => p.symbol), ...snap.orders.map((o) => o.symbol)])].sort().join(",");
  useEffect(() => {
    if (!symbols) return;
    const unsubs = symbols.split(",").map((sym) => stream.subscribe(sym, (t) => liveAccount.onPrice(sym, t.price, t.time)));
    return () => unsubs.forEach((u) => u());
  }, [symbols, stream]);
}
