import {
  BILLING_STANDING_LABEL,
  BILLING_STANDINGS,
  formatMoney,
  formatPhone,
  PROVIDER_TYPE_CONFIG,
  type AdminBillingOverviewDTO,
  type BillingStanding,
} from '@okoa/shared';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { errorMessage } from '../api';
import { RecordPayout } from '../components/RecordPayout';
import { Badge, Loading, Notice, PageHeader, Pager, Spinner } from '../components/ui';
import { formatDate, formatDateTime, STANDING_TONE } from '../format';
import { useBillingAccounts, useBillingOverview, useDecidePayment } from '../queries';

const isStanding = (v: string | null): v is BillingStanding =>
  !!v && (BILLING_STANDINGS as readonly string[]).includes(v);

export function Billing() {
  const overview = useBillingOverview();

  return (
    <div className="stack" style={{ gap: 24 }}>
      <PageHeader
        title="Billing"
        subtitle="Partner subscriptions and fees, and money drivers paid through the app that Okoa holds for partners until it is paid out."
      />
      {overview.data ? <Totals overview={overview.data} /> : <Loading />}
      {overview.data?.pendingPayments.length ? <PendingPayments overview={overview.data} /> : null}
      {overview.data?.payoutsDue.length ? <PayoutsDue overview={overview.data} /> : null}
      <Accounts />
    </div>
  );
}

function Totals({ overview: o }: { overview: AdminBillingOverviewDTO }) {
  const tiles: { label: string; value: string; highlight?: boolean; to?: string }[] = [
    { label: 'Partners owe Okoa', value: formatMoney(o.outstanding, o.currency) },
    { label: 'Okoa owes partners', value: formatMoney(o.owedToPartners, o.currency), highlight: o.owedToPartners > 0 },
    {
      label: 'Refunds to send',
      value: o.refundsDue.toLocaleString(),
      highlight: o.refundsDue > 0,
      to: '/payments?status=refund_due',
    },
    { label: 'Partner payments this month', value: formatMoney(o.collectedThisMonth, o.currency) },
    { label: 'Service fees this month', value: formatMoney(o.feesThisMonth, o.currency) },
    { label: 'Subscriptions this month', value: formatMoney(o.subscriptionsThisMonth, o.currency) },
    { label: 'Paused for non-payment', value: o.overdueProviders.toLocaleString(), highlight: o.overdueProviders > 0 },
  ];
  return (
    <div className="grid-stats">
      {tiles.map((t) => {
        const className = `card stat${t.highlight ? ' highlight' : ''}`;
        const body = (
          <>
            <span className="muted">{t.label}</span>
            <span className="value money">{t.value}</span>
          </>
        );
        return t.to ? (
          <Link key={t.label} to={t.to} className={className}>
            {body}
          </Link>
        ) : (
          <div key={t.label} className={className}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

function PayoutsDue({ overview }: { overview: AdminBillingOverviewDTO }) {
  const [paying, setPaying] = useState<string | null>(null);

  return (
    <div className="card">
      <div className="card-header">
        <h2>Payouts due</h2>
        <span className="muted small">
          Money drivers paid in the app for jobs and orders, less Okoa’s fees and anything the partner owes.
        </span>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Business</th>
              <th style={{ textAlign: 'right' }}>Okoa owes</th>
              <th>Pay to</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {overview.payoutsDue.map((p) =>
              paying === p.providerId ? (
                <tr key={p.providerId}>
                  <td colSpan={4}>
                    <div style={{ maxWidth: 420 }}>
                      <div className="cell-title" style={{ marginBottom: 8 }}>
                        {p.businessName}
                      </div>
                      <RecordPayout
                        providerId={p.providerId}
                        owed={p.amount}
                        currency={overview.currency}
                        payoutPhone={p.payoutPhone}
                        onDone={() => setPaying(null)}
                      />
                    </div>
                  </td>
                </tr>
              ) : (
                <tr key={p.providerId}>
                  <td>
                    <Link to={`/providers/${p.providerId}`} className="cell-title">
                      {p.businessName}
                    </Link>
                  </td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {formatMoney(p.amount, overview.currency)}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>{p.payoutPhone ? formatPhone(p.payoutPhone) : '—'}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button className="btn small success" onClick={() => setPaying(p.providerId)}>
                      Record payout
                    </button>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PendingPayments({ overview }: { overview: AdminBillingOverviewDTO }) {
  const decide = useDecidePayment();
  const [failing, setFailing] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function run(paymentId: string, decision: 'confirm' | 'fail') {
    setError(null);
    try {
      await decide.mutateAsync({ paymentId, decision, note: decision === 'fail' ? note.trim() : null });
      setFailing(null);
      setNote('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <h2>Payments to match</h2>
        <span className="muted small">
          Check each against the mobile money statement before confirming. Confirming updates the partner’s balance
          straight away.
        </span>
      </div>
      {error ? (
        <div className="card-body" style={{ paddingBottom: 0 }}>
          <Notice tone="danger" title={error} />
        </div>
      ) : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Business</th>
              <th style={{ textAlign: 'right' }}>Amount</th>
              <th>Paid from</th>
              <th>Reference</th>
              <th>Sent</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {overview.pendingPayments.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link to={`/providers/${p.providerId}`} className="cell-title">
                    {p.businessName}
                  </Link>
                </td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{formatMoney(p.amount, p.currency)}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{p.phone ? formatPhone(p.phone) : '—'}</td>
                <td className="muted">{p.reference}</td>
                <td className="muted" style={{ whiteSpace: 'nowrap' }}>
                  {formatDateTime(p.createdAt)}
                </td>
                <td style={{ textAlign: 'right' }}>
                  {failing === p.id ? (
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      <input
                        className="input"
                        placeholder="Why it could not be matched"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        style={{ width: 220 }}
                      />
                      <button className="btn small" onClick={() => setFailing(null)}>
                        Back
                      </button>
                      <button
                        className="btn small danger"
                        disabled={note.trim().length < 3 || decide.isPending}
                        onClick={() => void run(p.id, 'fail')}
                      >
                        Mark not received
                      </button>
                    </div>
                  ) : (
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      <button
                        className="btn small success"
                        disabled={decide.isPending}
                        onClick={() => void run(p.id, 'confirm')}
                      >
                        Confirm
                      </button>
                      <button className="btn small danger" disabled={decide.isPending} onClick={() => setFailing(p.id)}>
                        Not received
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Accounts() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const standingParam = params.get('standing');
  const standing = isStanding(standingParam) ? standingParam : undefined;
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [search, setSearch] = useState(q);
  const accounts = useBillingAccounts({ standing, q: q || undefined, page });

  const update = (next: { standing?: string; q?: string; page?: number }) => {
    const p = new URLSearchParams();
    const s = 'standing' in next ? next.standing : standing;
    const term = 'q' in next ? next.q : q;
    if (s) p.set('standing', s);
    if (term) p.set('q', term);
    if (next.page && next.page > 1) p.set('page', String(next.page));
    setParams(p, { replace: true });
  };

  const rows = accounts.data?.items ?? [];

  return (
    <div className="card">
      <div className="card-header">
        <h2>Partner accounts</h2>
      </div>
      <div className="card-body" style={{ paddingBottom: 0 }}>
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            update({ q: search.trim() || undefined });
          }}
        >
          <input
            className="input"
            placeholder="Business name or phone"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="select"
            value={standing ?? ''}
            onChange={(e) => update({ standing: e.target.value || undefined })}
          >
            <option value="">All accounts</option>
            {BILLING_STANDINGS.map((s) => (
              <option key={s} value={s}>
                {BILLING_STANDING_LABEL[s]}
              </option>
            ))}
          </select>
        </form>
      </div>
      {accounts.isPending ? (
        <div className="empty">
          <Spinner />
        </div>
      ) : rows.length === 0 ? (
        <div className="empty">No accounts match.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Business</th>
                <th>Standing</th>
                <th style={{ textAlign: 'right' }}>Balance</th>
                <th>Trial ends</th>
                <th>Next renewal</th>
                <th>Last payment</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.providerId} className="link" onClick={() => navigate(`/providers/${r.providerId}`)}>
                  <td>
                    <div className="cell-title">{r.businessName}</div>
                    <div className="muted small">
                      {PROVIDER_TYPE_CONFIG[r.type].label} · {formatPhone(r.ownerPhone)}
                    </div>
                  </td>
                  <td>
                    <span className="row">
                      <Badge tone={STANDING_TONE[r.standing]}>{BILLING_STANDING_LABEL[r.standing]}</Badge>
                      {r.pendingPayments ? <Badge tone="info">{r.pendingPayments} to match</Badge> : null}
                    </span>
                  </td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {r.balance < 0 ? (
                      <span style={{ color: 'var(--success)' }}>{formatMoney(-r.balance, 'UGX')} owed to them</span>
                    ) : (
                      formatMoney(r.balance, 'UGX')
                    )}
                  </td>
                  <td className="muted">{formatDate(r.trialEndsAt)}</td>
                  <td className="muted">{formatDate(r.nextRenewalAt)}</td>
                  <td className="muted">{formatDate(r.lastPaymentAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {accounts.data ? (
        <Pager
          page={accounts.data.page}
          pageSize={accounts.data.pageSize}
          total={accounts.data.total}
          onPage={(p) => update({ page: p })}
        />
      ) : null}
    </div>
  );
}
