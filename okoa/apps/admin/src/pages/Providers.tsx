import {
  PROVIDER_STATUS_LABEL,
  PROVIDER_STATUSES,
  PROVIDER_TYPE_CONFIG,
  PROVIDER_TYPES,
  formatPhone,
  type AdminProviderRowDTO,
  type ProviderStatus,
  type ProviderType,
} from '@okoa/shared';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Badge, PageHeader, Pager, Spinner } from '../components/ui';
import { PROVIDER_TONE, timeAgo } from '../format';
import { useProviders } from '../queries';

const isStatus = (v: string | null): v is ProviderStatus => !!v && (PROVIDER_STATUSES as readonly string[]).includes(v);
const isType = (v: string | null): v is ProviderType => !!v && (PROVIDER_TYPES as readonly string[]).includes(v);

const TABS: (ProviderStatus | 'all')[] = [
  'all',
  'pending_review',
  'changes_requested',
  'approved',
  'rejected',
  'suspended',
  'draft',
];

export function Providers({ queue = false }: { queue?: boolean }) {
  const [params, setParams] = useSearchParams();
  const statusParam = params.get('status');
  const typeParam = params.get('type');
  const status: ProviderStatus | undefined = queue ? 'pending_review' : isStatus(statusParam) ? statusParam : undefined;
  const type = isType(typeParam) ? typeParam : undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [search, setSearch] = useState(params.get('q') ?? '');
  const q = params.get('q') ?? undefined;

  const providers = useProviders({ status, type, q, page });

  const update = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  // Debounce the search box so the list does not refetch on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get('q') ?? '') !== search.trim()) update({ q: search.trim() || undefined });
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  return (
    <div>
      <PageHeader
        title={queue ? 'Verification queue' : 'Providers'}
        subtitle={
          queue
            ? 'Businesses that submitted documents, oldest first. Review every required document before deciding.'
            : 'Every business that has started registering as an Okoa partner.'
        }
      />

      {!queue ? (
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={(status ?? 'all') === t}
              className={(status ?? 'all') === t ? 'active' : undefined}
              onClick={() => update({ status: t === 'all' ? undefined : t })}
            >
              {t === 'all' ? 'All' : PROVIDER_STATUS_LABEL[t]}
            </button>
          ))}
        </div>
      ) : null}

      <div className="toolbar">
        <input
          className="input"
          placeholder="Search business, owner or phone"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select" value={type ?? ''} onChange={(e) => update({ type: e.target.value || undefined })}>
          <option value="">All business types</option>
          {PROVIDER_TYPES.map((t) => (
            <option key={t} value={t}>
              {PROVIDER_TYPE_CONFIG[t].label}
            </option>
          ))}
        </select>
      </div>

      <div className="card">
        <ProviderTable rows={providers.data?.items ?? []} loading={providers.isPending} queue={queue} />
        {providers.data ? (
          <Pager
            page={providers.data.page}
            pageSize={providers.data.pageSize}
            total={providers.data.total}
            onPage={(p) => update({ page: String(p) })}
          />
        ) : null}
      </div>
    </div>
  );
}

export function ProviderTable({
  rows,
  loading,
  compact,
  queue,
}: {
  rows: AdminProviderRowDTO[];
  loading: boolean;
  compact?: boolean;
  queue?: boolean;
}) {
  const navigate = useNavigate();
  if (loading) {
    return (
      <div className="empty">
        <Spinner />
      </div>
    );
  }
  if (!rows.length) {
    return <div className="empty">{queue || compact ? 'Nothing waiting for review.' : 'No providers match.'}</div>;
  }
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Business</th>
            {!compact ? <th>Owner</th> : null}
            <th>Status</th>
            <th>Documents</th>
            <th>Submitted</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className="link" onClick={() => navigate(`/providers/${p.id}`)}>
              <td>
                <div className="cell-title">{p.businessName}</div>
                <div className="muted small">{PROVIDER_TYPE_CONFIG[p.type].label}</div>
              </td>
              {!compact ? (
                <td>
                  <div>{p.ownerName}</div>
                  <div className="muted small">{formatPhone(p.ownerPhone)}</div>
                </td>
              ) : null}
              <td>
                <Badge tone={PROVIDER_TONE[p.status]}>{PROVIDER_STATUS_LABEL[p.status]}</Badge>
              </td>
              <td>
                {p.documentsPending ? (
                  <Badge tone="info">{p.documentsPending} to review</Badge>
                ) : (
                  <span className="muted">{p.documentsTotal} uploaded</span>
                )}
              </td>
              <td className="muted">{p.submittedAt ? timeAgo(p.submittedAt) : 'Not yet'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
