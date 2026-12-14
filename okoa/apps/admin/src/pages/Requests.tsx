import {
  formatMoney,
  formatPhone,
  jobTitle,
  REQUEST_STATUSES,
  type AdminRequestRowDTO,
  type RequestStatus,
} from '@okoa/shared';
import { useSearchParams } from 'react-router';
import { Badge, PageHeader, Pager, Spinner } from '../components/ui';
import { formatDateTime, REQUEST_LABEL, REQUEST_TONE } from '../format';
import { useRequests } from '../queries';

const isStatus = (v: string | null): v is RequestStatus => !!v && (REQUEST_STATUSES as readonly string[]).includes(v);

export function Requests() {
  const [params, setParams] = useSearchParams();
  const statusParam = params.get('status');
  const status = isStatus(statusParam) ? statusParam : undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const requests = useRequests({ status, page });

  const update = (next: { status?: string; page?: number }) => {
    const p = new URLSearchParams();
    const s = 'status' in next ? next.status : status;
    if (s) p.set('status', s);
    if (next.page && next.page > 1) p.set('page', String(next.page));
    setParams(p, { replace: true });
  };

  const rows = requests.data?.items ?? [];

  return (
    <div>
      <PageHeader title="Requests" subtitle="Every help request from drivers, newest first. Refreshes automatically." />

      <div className="toolbar">
        <select
          className="select"
          value={status ?? ''}
          onChange={(e) => update({ status: e.target.value || undefined })}
        >
          <option value="">All statuses</option>
          {REQUEST_STATUSES.map((s) => (
            <option key={s} value={s}>
              {REQUEST_LABEL[s]}
            </option>
          ))}
        </select>
      </div>

      <div className="card">
        {requests.isPending ? (
          <div className="empty">
            <Spinner />
          </div>
        ) : rows.length === 0 ? (
          <div className="empty">No requests match.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Status</th>
                  <th>Driver</th>
                  <th>Provider</th>
                  <th>Pickup</th>
                  <th style={{ textAlign: 'right' }}>Price</th>
                  <th style={{ textAlign: 'right' }}>Fee</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div className="cell-title nowrap">{r.code}</div>
                      <div className="muted small">{jobTitle(r.job)}</div>
                    </td>
                    <td>
                      <Badge tone={REQUEST_TONE[r.status]}>{REQUEST_LABEL[r.status]}</Badge>
                    </td>
                    <td>{formatPhone(r.customerPhone)}</td>
                    <td>{r.providerName ?? <span className="muted">—</span>}</td>
                    <td className="muted" style={{ maxWidth: 260 }}>
                      {r.pickupAddress ?? 'Pinned location'}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <PriceCell row={r} />
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {r.serviceFee ? formatMoney(r.serviceFee, 'UGX') : <span className="muted">—</span>}
                    </td>
                    <td className="muted" style={{ whiteSpace: 'nowrap' }}>
                      {formatDateTime(r.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {requests.data ? (
          <Pager
            page={requests.data.page}
            pageSize={requests.data.pageSize}
            total={requests.data.total}
            onPage={(p) => update({ page: p })}
          />
        ) : null}
      </div>
    </div>
  );
}

/** Final amount once done; otherwise the locked or estimated price, marked as such. */
function PriceCell({ row }: { row: AdminRequestRowDTO }) {
  if (row.finalAmount !== null) return <>{formatMoney(row.finalAmount, 'UGX')}</>;
  if (row.price === null) return <>—</>;
  const assigned = row.status !== 'searching' && row.status !== 'expired' && row.status !== 'cancelled';
  const label = row.pricingMode === 'estimate' ? 'diagnosis' : assigned ? 'fixed' : 'from';
  return (
    <span className="muted">
      {formatMoney(row.price, 'UGX')} <span className="small">· {label}</span>
    </span>
  );
}
