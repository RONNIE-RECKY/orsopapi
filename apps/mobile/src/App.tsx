import { useAlertMonitor } from "./api/alertMonitor";
import { Icon } from "./components/Icon";
import { ToastHost } from "./components/Toast";
import { AlertsScreen } from "./screens/AlertsScreen";
import { ChartScreen } from "./screens/ChartScreen";
import { MenuScreen } from "./screens/MenuScreen";
import { AuthScreen } from "./screens/AuthScreen";
import { NewsScreen } from "./screens/NewsScreen";
import { PlansScreen } from "./screens/PlansScreen";
import { WatchlistScreen } from "./screens/WatchlistScreen";
import { useNewsFeed } from "./state/useNews";
import { useLivePaperFeed } from "./state/paper";
import { useStore, type Tab } from "./state/store";

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "watchlist", label: "Watchlist", icon: "list" },
  { id: "chart", label: "Chart", icon: "chart" },
  { id: "quant", label: "Quant", icon: "spark" },
  { id: "news", label: "News", icon: "news" },
  { id: "menu", label: "Menu", icon: "menu" },
];

export function App() {
  const signedIn = useStore((s) => Boolean(s.settings.token));
  if (!signedIn) {
    return (
      <div className="app">
        <main className="content"><AuthScreen /></main>
        <ToastHost />
      </div>
    );
  }
  return <SignedInApp />;
}

function SignedInApp() {
  const tab = useStore((s) => s.tab);
  const setTab = useStore((s) => s.setTab);
  useAlertMonitor();
  useLivePaperFeed();
  useNewsFeed();

  return (
    <div className="app">
      <main className="content">
        {/* The chart stays mounted under the Quant tab so its data and replay state survive switching. */}
        {(tab === "chart" || tab === "quant") && <ChartScreen quantMode={tab === "quant"} />}
        {tab === "watchlist" && <WatchlistScreen />}
        {tab === "alerts" && <AlertsScreen />}
        {tab === "news" && <NewsScreen />}
        {tab === "plans" && <PlansScreen />}
        {tab === "menu" && <MenuScreen />}
      </main>
      <nav className="tabbar" aria-label="Main">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id || (t.id === "menu" && (tab === "alerts" || tab === "plans")) ? "active" : ""} onClick={() => setTab(t.id)} aria-current={tab === t.id ? "page" : undefined}>
            <span className="tab-icon"><Icon name={t.icon} size={20} /></span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      <ToastHost />
    </div>
  );
}
