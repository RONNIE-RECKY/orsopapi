import {
  formatMoney,
  formatPhone,
  MOBILE_PAYMENT_PURPOSE_LABEL,
  MOBILE_PAYMENT_PURPOSES,
  MOBILE_PAYMENT_STATUS_LABEL,
  MOBILE_PAYMENT_STATUSES,
  type AdminMobilePaymentRowDTO,
  type MobilePaymentPurpose,
  type MobilePaymentStatus,
} from '@okoa/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { errorMessage } from '../api';
import { Badge, Notice, PageHeader, Pager, Spinner } from '../components/ui';
import { formatDateTime, MOBILE_PAYMENT_TONE } from '../format';
import { useMarkRefunded, useMobilePayments } from '../queries';

const isStatus = (v: string | null): v is MobilePaymentStatus =>
  !!v && (MOBILE_PAYMENT_STATUSES as readonly string[]).includes(v);
const isPurpose = (v: string | null): v is MobilePaymentPurpose =>
  !!v && (MOBILE_PAYMENT_PURPOSES as readonly string[]).includes(v);

export function Payments() {
  const [params, setParams] = useSearchParams();
  const statusParam = params.get('status');
  const purposeParam = params.get('purpose');
  const status = isStatus(statusParam) ? statusParam : undefined;
  const purpose = isPurpose(purposeParam) ? purposeParam : undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const payments = useMobilePayments({ status, purpose, page });

  const update = (next: { status?: string; purpose?: string; page?: number }) => {
    const p = new URLSearchParams();
    const s = 'status' in next ? next.status : status;
    const pu = 'purpose' in next ? next.purpose : purpose;
    if (s) p.set('status', s);
    if (pu) p.set('purpose', pu);
    if (next.page && next.page > 1) p.set('page', String(next.page));
    setParams(p, { replace: true });
  };

  const rows = payments.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Payments in the app"
        subtitle="Mobile money paid by drivers for service fees, bills and shop orders, and by partners for their Okoa bill. When a payment has to go back, send it from the collection account and record the reference here."
      />

      <div className="toolbar">
        <select
          className="select"
          value={status ?? ''}
          onChange={(e) => update({ status: e.target.value || undefined })}
        >
          <option value="">All statuses</option>
          {MOBILE_PAYMENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {MOBILE_PAYMENT_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <select
          className="select"
          value={purpose ?? ''}
          onChange={(e) => update({ purpose: e.target.value || undefined })}
        >
          <option value="">Everything</option>
          {MOBILE_PAYMENT_PURPOSES.map((p) => (
            <option key={p} value={p}>
              {MOBILE_PAYMENT_PURPOSE_LABEL[p]}
            </option>
          ))}
        </select>
      </div>

      <div className="card">
        {payments.isPending ? (
          <div className="empty">
            <Spinner />
          </div>
        ) : rows.length === 0 ? (
          <div className="empty">No payments match.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Payment</th>
                  <th>For</th>
                  <th>Paid by</th>
                  <th>Business</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th>Status</th>
                  <th>Started</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <PaymentRow key={p.id} payment={p} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {payments.data ? (
          <Pager
            page={payments.data.page}
            pageSize={payments.data.pageSize}
            total={payments.data.total}
            onPage={(p) => update({ page: p })}
          />
        ) : null}
      </div>
    </div>
  );
}

function PaymentRow({ payment: p }: { payment: AdminMobilePaymentRowDTO }) {
  const refund = useMarkRefunded();
  const [open, setOpen] = useState(false);
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setError(null);
    try {
      await refund.mutateAsync({ paymentId: p.id, reference: reference.trim() });
      setOpen(false);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <tr>
      <td>
        <div className="cell-title nowrap">{p.reference}</div>
      </td>
      <td>
        <div className="nowrap">{MOBILE_PAYMENT_PURPOSE_LABEL[p.purpose]}</div>
        {p.subjectCode ? <div className="muted small">{p.subjectCode}</div> : null}
      </td>
      <td>
        <div>{p.payerName ?? '—'}</div>
        <div className="muted small nowrap">{formatPhone(p.phone)}</div>
      </td>
      <td>{p.businessName ?? <span className="muted">—</span>}</td>
      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{formatMoney(p.amount, p.currency)}</td>
      <td>
        <Badge tone={MOBILE_PAYMENT_TONE[p.status]}>{MOBILE_PAYMENT_STATUS_LABEL[p.status]}</Badge>
        {p.failureReason ? <div className="muted small">{p.failureReason}</div> : null}
      </td>
      <td className="muted" style={{ whiteSpace: 'nowrap' }}>
        {formatDateTime(p.createdAt)}
      </td>
      <td style={{ textAlign: 'right' }}>
        {p.status !== 'refund_due' ? null : open ? (
          <div className="stack" style={{ gap: 6, alignItems: 'flex-end' }}>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <input
                className="input"
                placeholder="Refund transaction ref."
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                style={{ width: 200 }}
              />
              <button className="btn small" onClick={() => setOpen(false)}>
                Back
              </button>
              <button
                className="btn small success"
                disabled={reference.trim().length < 3 || refund.isPending}
                onClick={() => void save()}
              >
                Save
              </button>
            </div>
            {error ? <Notice tone="danger" title={error} /> : null}
          </div>
        ) : (
          <button className="btn small" onClick={() => setOpen(true)}>
            Mark refunded
          </button>
        )}
      </td>
    </tr>
  );
}
