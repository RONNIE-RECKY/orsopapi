import { formatMoney, PROVIDER_TYPE_CONFIG, PROVIDER_TYPES } from '@okoa/shared';
import { Link } from 'react-router';
import { Loading, PageHeader } from '../components/ui';
import { useProviders, useStats } from '../queries';
import { ProviderTable } from './Providers';

export function Overview() {
  const stats = useStats();
  const queue = useProviders({ status: 'pending_review', page: 1 });
  if (!stats.data) return <Loading />;
  const s = stats.data;
  const maxByType = Math.max(1, ...PROVIDER_TYPES.map((t) => s.providersByType[t] ?? 0));

  const tiles = [
    { label: 'Awaiting verification', value: s.pendingReviews, to: '/verification', highlight: s.pendingReviews > 0 },
    { label: 'Verified providers', value: s.approvedProviders, to: '/providers?status=approved' },
    { label: 'Providers online now', value: s.providersOnline },
    { label: 'Active requests', value: s.activeRequests, to: '/requests' },
    { label: 'Completed today', value: s.completedToday, to: '/requests?status=completed' },
    { label: 'Registered drivers', value: s.customers },
    { label: 'Open shop orders', value: s.openOrders, to: '/orders' },
    { label: 'Fees earned this month', value: s.feesThisMonth, money: true, to: '/billing' },
    { label: 'Owed by partners', value: s.outstandingBalance, money: true, to: '/billing' },
  ];

  return (
    <div className="stack" style={{ gap: 24 }}>
      <PageHeader title="Overview" subtitle="Partners, roadside requests, shop orders and billing at a glance." />

      <div className="grid-stats">
        {tiles.map((t) => {
          const body = (
            <>
              <span className="muted">{t.label}</span>
              {'money' in t && t.money ? (
                <span className="value money">{formatMoney(t.value, 'UGX')}</span>
              ) : (
                <span className="value">{t.value.toLocaleString()}</span>
              )}
            </>
          );
          return t.to ? (
            <Link key={t.label} to={t.to} className={`card stat${t.highlight ? ' highlight' : ''}`}>
              {body}
            </Link>
          ) : (
            <div key={t.label} className="card stat">
              {body}
            </div>
          );
        })}
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-header">
            <h2>Waiting for review</h2>
            <Link to="/verification" className="btn small">
              Open queue
            </Link>
          </div>
          <ProviderTable rows={queue.data?.items.slice(0, 6) ?? []} loading={queue.isPending} compact />
        </div>

        <div className="card">
          <div className="card-header">
            <h2>Verified by type</h2>
          </div>
          <div className="card-body stack" style={{ gap: 14 }}>
            {PROVIDER_TYPES.map((t) => {
              const n = s.providersByType[t] ?? 0;
              return (
                <div key={t} className="stack" style={{ gap: 6 }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span>{PROVIDER_TYPE_CONFIG[t].plural}</span>
                    <strong>{n}</strong>
                  </div>
                  <div style={{ height: 6, borderRadius: 3, background: 'var(--canvas)' }}>
                    <div
                      style={{
                        width: `${(n / maxByType) * 100}%`,
                        height: 6,
                        borderRadius: 3,
                        background: 'var(--brand)',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
