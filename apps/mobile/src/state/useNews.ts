import { useEffect, useState } from "react";
import type { NewsItem } from "../api/client";
import { haptic, notify } from "../api/notify";
import { useServices } from "../api/services";
import { useStore } from "./store";

let cache: { key: string; items: NewsItem[]; features: { calls: boolean; scenarios: boolean } } | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function merge(item: NewsItem) {
  if (!cache) return;
  const i = cache.items.findIndex((x) => x.id === item.id);
  if (i >= 0) cache.items[i] = item;
  else cache.items = [...cache.items, item].sort((a, b) => a.time - b.time);
  cache.items = [...cache.items];
}

export function callText(item: NewsItem): string {
  const c = item.call;
  if (!c) return "";
  if (c.direction === "flat") return "In line: no edge on the first minute";
  return `XAUUSD first minute ${c.direction === "up" ? "▲ UP" : "▼ DOWN"} · ${Math.round(c.probability * 100)}%`;
}

/** Keeps the news list live and raises an alert when a release prints (app-wide). */
export function useNewsFeed() {
  const { api, stream, key } = useServices();
  const newsAlerts = useStore((s) => s.settings.newsAlerts);
  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .news(7)
        .then((r) => {
          if (!alive) return;
          cache = { key, items: r.items, features: r.features };
          emit();
        })
        .catch(() => {});
    void load();
    const id = setInterval(load, 5 * 60_000);
    const off = stream.onNews((item) => {
      merge(item);
      emit();
      if (newsAlerts && item.impact === "high") {
        void haptic("heavy");
        void notify(`${item.title}: ${item.actualText ?? item.actual} (f ${item.forecastText ?? item.forecast})`, callText(item) || "Released");
      }
    });
    return () => {
      alive = false;
      clearInterval(id);
      off();
    };
  }, [api, stream, key, newsAlerts]);
}

export function useNews() {
  const { key } = useServices();
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return cache?.key === key ? cache : undefined;
}
