import {
  BILLING_STANDING_LABEL,
  CHARGE_KIND_LABEL,
  DOCUMENT_CONFIG,
  formatMoney,
  formatPhone,
  hasRate,
  JOB_TYPE_CONFIG,
  PAYMENT_METHOD_LABEL,
  PAYMENT_METHODS,
  PROVIDER_RATE_KEYS,
  PROVIDER_STATUS_LABEL,
  PROVIDER_TYPE_CONFIG,
  RATE_FIELD_CONFIG,
  type AdminProviderDetailDTO,
  type PaymentMethod,
  type ProviderDocumentDTO,
  type RequirementDTO,
} from '@okoa/shared';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError, errorMessage, useSession } from '../api';
import { BackIcon, ExternalIcon } from '../components/icons';
import { RecordPayout } from '../components/RecordPayout';
import { Badge, Loading, Notice, PageHeader } from '../components/ui';
import {
  auditLabel,
  formatDate,
  formatDateTime,
  PAYMENT_TONE,
  PROVIDER_TONE,
  STANDING_TONE,
  type Tone,
} from '../format';
import {
  useAdjustBalance,
  useDecide,
  useProvider,
  useRecordPayment,
  useReviewDocument,
  type Decision,
} from '../queries';

export function ProviderDetail() {
  const { id = '' } = useParams();
  const query = useProvider(id);
  const provider = query.data;

  if (query.error) {
    return (
      <Notice tone="danger" title="Could not load this provider">
        {errorMessage(query.error)}
      </Notice>
    );
  }
  if (!provider) return <Loading />;

  const cfg = PROVIDER_TYPE_CONFIG[provider.type];

  return (
    <div>
      <Link to={provider.status === 'pending_review' ? '/verification' : '/providers'} className="back">
        <BackIcon size={16} /> {provider.status === 'pending_review' ? 'Verification queue' : 'Providers'}
      </Link>
      <PageHeader
        title={provider.businessName}
        subtitle={
          <span className="row" style={{ gap: 10 }}>
            <span>{cfg.label}</span>
            <Badge tone={PROVIDER_TONE[provider.status]}>{PROVIDER_STATUS_LABEL[provider.status]}</Badge>
            {provider.submittedAt ? <span>Submitted {formatDateTime(provider.submittedAt)}</span> : null}
          </span>
        }
      />

      <div className="two-col">
        <div className="stack" style={{ gap: 20 }}>
          {provider.statusReason ? (
            <Notice tone={PROVIDER_TONE[provider.status]} title="Last message to the provider">
              {provider.statusReason}
            </Notice>
          ) : null}
          <Documents provider={provider} />
        </div>

        <div className="stack" style={{ gap: 20 }}>
          <DecisionPanel provider={provider} />
          {provider.billing ? <BillingPanel provider={provider} /> : null}
          <BusinessFacts provider={provider} />
          <PricesPanel provider={provider} />
          <ReviewChecklist />
          <AuditTrail provider={provider} />
        </div>
      </div>
    </div>
  );
}

/* ---------- Documents ---------- */

const DOC_TONE: Record<RequirementDTO['status'], Tone> = {
  missing: 'neutral',
  pending: 'info',
  approved: 'success',
  rejected: 'danger',
  superseded: 'neutral',
};

const DOC_LABEL: Record<RequirementDTO['status'], string> = {
  missing: 'Not uploaded',
  pending: 'To review',
  approved: 'Approved',
  rejected: 'Rejected',
  superseded: 'Replaced',
};

const REJECT_REASONS = [
  'The photo is blurred or too dark to read.',
  'The name does not match the owner’s National ID.',
  'This document has expired.',
  'This is not the document we asked for.',
  'Part of the document is cut off. Show all four corners.',
];

function Documents({ provider }: { provider: AdminProviderDetailDTO }) {
  const required = provider.requirements.filter((r) => r.required);
  const optional = provider.requirements.filter((r) => !r.required && r.status !== 'missing');
  const outstanding = required.filter((r) => r.status !== 'approved').length;

  return (
    <div className="card">
      <div className="card-header">
        <h2>Documents</h2>
        <span className="muted small">
          {outstanding
            ? `${outstanding} of ${required.length} required not yet approved`
            : 'All required documents approved'}
        </span>
      </div>
      <div className="card-body doc-grid">
        {[...required, ...optional].map((r) => (
          <DocumentCard
            key={r.type}
            providerId={provider.id}
            requirement={r}
            document={provider.documents.find((d) => d.type === r.type) ?? null}
          />
        ))}
      </div>
    </div>
  );
}

function DocumentCard({
  providerId,
  requirement,
  document: doc,
}: {
  providerId: string;
  requirement: RequirementDTO;
  document: ProviderDocumentDTO | null;
}) {
  const review = useReviewDocument(providerId);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const cfg = DOCUMENT_CONFIG[requirement.type];

  async function decide(decision: 'approve' | 'reject') {
    if (!doc) return;
    setError(null);
    try {
      await review.mutateAsync({ documentId: doc.id, decision, reason: decision === 'reject' ? reason.trim() : null });
      setRejecting(false);
      setReason('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className={`card doc${doc ? '' : ' doc-missing'}`}>
      <div className="doc-preview">
        {doc?.url ? (
          doc.mimeType === 'application/pdf' ? (
            <iframe src={doc.url} title={cfg.label} />
          ) : (
            <img src={doc.url} alt={cfg.label} />
          )
        ) : (
          <span>{doc ? 'Preview unavailable' : 'Not uploaded yet'}</span>
        )}
        {doc?.url ? (
          <a className="btn small open" href={doc.url} target="_blank" rel="noreferrer">
            Open <ExternalIcon size={14} />
          </a>
        ) : null}
      </div>
      <div className="doc-body">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h3>{cfg.label}</h3>
            <div className="muted small">{requirement.required ? 'Required' : 'Optional'}</div>
          </div>
          <Badge tone={DOC_TONE[requirement.status]}>{DOC_LABEL[requirement.status]}</Badge>
        </div>
        {doc ? (
          <div className="muted small">
            {doc.fileName} · {(doc.sizeBytes / 1024).toFixed(0)} KB · uploaded {formatDateTime(doc.createdAt)}
          </div>
        ) : (
          <div className="muted small">{cfg.hint}</div>
        )}
        {requirement.status === 'rejected' && requirement.rejectionReason ? (
          <Notice tone="danger" title="Sent back">
            {requirement.rejectionReason}
          </Notice>
        ) : null}
        {error ? <Notice tone="danger" title={error} /> : null}

        {doc && (doc.status === 'pending' || doc.status === 'approved') ? (
          rejecting ? (
            <div className="stack" style={{ gap: 8 }}>
              <div className="reasons">
                {REJECT_REASONS.map((r) => (
                  <button key={r} type="button" onClick={() => setReason(r)}>
                    {r.split(/[.,]/)[0]}
                  </button>
                ))}
              </div>
              <textarea
                className="input"
                placeholder="Tell the provider what to fix. They see this message."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <div className="row">
                <button className="btn small" onClick={() => setRejecting(false)}>
                  Cancel
                </button>
                <button
                  className="btn small danger"
                  disabled={reason.trim().length < 5 || review.isPending}
                  onClick={() => void decide('reject')}
                >
                  Send back
                </button>
              </div>
            </div>
          ) : (
            <div className="row" style={{ marginTop: 'auto' }}>
              {doc.status === 'pending' ? (
                <button
                  className="btn small success"
                  disabled={review.isPending}
                  onClick={() => void decide('approve')}
                >
                  Approve
                </button>
              ) : null}
              <button className="btn small danger" disabled={review.isPending} onClick={() => setRejecting(true)}>
                Reject
              </button>
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}

/* ---------- Decision ---------- */

const DECISIONS: Record<
  Decision,
  { label: string; button: string; className: string; needsReason: boolean; placeholder?: string }
> = {
  approve: { label: 'Approve and publish', button: 'Approve', className: 'btn success', needsReason: false },
  request_changes: {
    label: 'Ask for changes',
    button: 'Send request',
    className: 'btn',
    needsReason: true,
    placeholder: 'Summarise what the provider needs to fix. They see this message.',
  },
  reject: {
    label: 'Reject application',
    button: 'Reject',
    className: 'btn danger',
    needsReason: true,
    placeholder: 'Why this business cannot be verified. The provider sees this message.',
  },
  suspend: {
    label: 'Suspend provider',
    button: 'Suspend',
    className: 'btn danger',
    needsReason: true,
    placeholder: 'What happened. The provider is taken offline immediately.',
  },
  reinstate: { label: 'Reinstate provider', button: 'Reinstate', className: 'btn success', needsReason: false },
};

const AVAILABLE: Partial<Record<AdminProviderDetailDTO['status'], Decision[]>> = {
  pending_review: ['approve', 'request_changes', 'reject'],
  changes_requested: ['reject'],
  approved: ['suspend'],
  suspended: ['reinstate'],
};

function DecisionPanel({ provider }: { provider: AdminProviderDetailDTO }) {
  const decide = useDecide(provider.id);
  const [selected, setSelected] = useState<Decision | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const options = AVAILABLE[provider.status] ?? [];

  const outstanding = provider.requirements.filter((r) => r.required && r.status !== 'approved');
  const pendingDocs = provider.requirements.filter((r) => r.status === 'pending').length;

  if (!options.length) {
    return (
      <div className="card card-body stack" style={{ gap: 8 }}>
        <h2>Decision</h2>
        <p className="muted">
          {provider.status === 'draft'
            ? 'The provider has not submitted their application yet.'
            : 'No action is available for this provider right now.'}
        </p>
      </div>
    );
  }

  async function confirm() {
    if (!selected) return;
    setError(null);
    try {
      await decide.mutateAsync({ decision: selected, reason: reason.trim() || null });
      setSelected(null);
      setReason('');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'documents_not_approved') {
        setError('Approve every required document before approving the business.');
      } else {
        setError(errorMessage(err));
      }
    }
  }

  const current = selected ? DECISIONS[selected] : null;

  return (
    <div className="card">
      <div className="card-header">
        <h2>Decision</h2>
      </div>
      <div className="card-body stack" style={{ gap: 12 }}>
        {provider.status === 'pending_review' ? (
          outstanding.length ? (
            <p className="muted small">
              {pendingDocs
                ? `Review the ${pendingDocs} pending document${pendingDocs === 1 ? '' : 's'} first.`
                : 'Some required documents were sent back.'}{' '}
              Approval unlocks once every required document is approved.
            </p>
          ) : (
            <Notice tone="success" title="Ready to approve">
              Every required document has been approved.
            </Notice>
          )
        ) : null}

        {!selected ? (
          <div className="stack" style={{ gap: 8 }}>
            {options.map((d) => (
              <button
                key={d}
                className={`${DECISIONS[d].className} block`}
                disabled={d === 'approve' && outstanding.length > 0}
                onClick={() => {
                  setSelected(d);
                  if (d === 'request_changes' && !reason) setReason(changesSummary(provider));
                }}
              >
                {DECISIONS[d].label}
              </button>
            ))}
          </div>
        ) : (
          <div className="stack" style={{ gap: 10 }}>
            <strong>{current!.label}</strong>
            {current!.placeholder ? (
              <textarea
                className="input"
                placeholder={current!.placeholder}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            ) : (
              <p className="muted small">The provider is notified straight away.</p>
            )}
            {error ? <Notice tone="danger" title={error} /> : null}
            <div className="row">
              <button className="btn" onClick={() => setSelected(null)}>
                Back
              </button>
              <button
                className={current!.className}
                disabled={decide.isPending || (current!.needsReason && reason.trim().length < 5)}
                onClick={() => void confirm()}
              >
                {current!.button}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** A starting message listing the documents that were sent back. */
function changesSummary(provider: AdminProviderDetailDTO) {
  const rejected = provider.requirements.filter((r) => r.status === 'rejected');
  if (!rejected.length) return '';
  const names = rejected.map((r) => DOCUMENT_CONFIG[r.type].label);
  return `Please upload a new ${names.join(', ')}. See the note on ${rejected.length === 1 ? 'the document' : 'each document'} for details.`;
}

/* ---------- Side panels ---------- */

function BusinessFacts({ provider }: { provider: AdminProviderDetailDTO }) {
  const loc = provider.location;
  const fuel = provider.fuelPrices;
  return (
    <div className="card">
      <div className="card-header">
        <h2>Business</h2>
      </div>
      <div className="card-body">
        <dl className="facts">
          <dt>Owner</dt>
          <dd>{provider.ownerName}</dd>
          <dt>Account phone</dt>
          <dd>
            <a href={`tel:${provider.ownerPhone}`}>{formatPhone(provider.ownerPhone)}</a>
          </dd>
          <dt>Customer line</dt>
          <dd>{provider.contactPhone ? formatPhone(provider.contactPhone) : '—'}</dd>
          <dt>WhatsApp</dt>
          <dd>{provider.whatsapp ? formatPhone(provider.whatsapp) : '—'}</dd>
          <dt>Address</dt>
          <dd>{provider.address ?? '—'}</dd>
          <dt>Location</dt>
          <dd>
            {loc ? (
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`}
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--info)' }}
              >
                {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
              </a>
            ) : (
              'Not set'
            )}
          </dd>
          <dt>Hours</dt>
          <dd>{provider.openingHours ?? '—'}</dd>
          {PROVIDER_TYPE_CONFIG[provider.type].dispatchable ? (
            <>
              <dt>Travels to drivers</dt>
              <dd>{provider.offersMobileService ? `Yes, up to ${provider.serviceRadiusKm} km` : 'No'}</dd>
            </>
          ) : null}
          {fuel ? (
            <>
              <dt>Pump prices</dt>
              <dd>
                {fuel.petrol ? `Petrol ${formatMoney(fuel.petrol, 'UGX')}` : ''}
                {fuel.petrol && fuel.diesel ? ' · ' : ''}
                {fuel.diesel ? `Diesel ${formatMoney(fuel.diesel, 'UGX')}` : ''}
              </dd>
            </>
          ) : null}
          <dt>Services</dt>
          <dd>
            {provider.services.length
              ? provider.services.map((s) => (
                  <span key={s} className="tag">
                    {s}
                  </span>
                ))
              : '—'}
          </dd>
          {provider.description ? (
            <>
              <dt>About</dt>
              <dd>{provider.description}</dd>
            </>
          ) : null}
          <dt>Joined</dt>
          <dd>{formatDateTime(provider.createdAt)}</dd>
        </dl>
      </div>
    </div>
  );
}

function PricesPanel({ provider }: { provider: AdminProviderDetailDTO }) {
  const keys = PROVIDER_RATE_KEYS[provider.type];
  return (
    <div className="card">
      <div className="card-header">
        <h2>Prices</h2>
        <span className="muted small">Set by the partner</span>
      </div>
      <div className="card-body stack" style={{ gap: 12 }}>
        <dl className="facts">
          {keys.map((k) => (
            <div key={k} style={{ display: 'contents' }}>
              <dt>{RATE_FIELD_CONFIG[k].label}</dt>
              <dd>
                {hasRate(provider.rates, k) ? (
                  <>
                    {formatMoney(provider.rates[k]!, 'UGX')}
                    {RATE_FIELD_CONFIG[k].unit ? ` ${RATE_FIELD_CONFIG[k].unit}` : ''}
                  </>
                ) : (
                  <span className="muted">Not set</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
        <div>
          <div className="muted small" style={{ marginBottom: 6 }}>
            Receives offers for
          </div>
          {provider.pricedJobs.length ? (
            provider.pricedJobs.map((j) => (
              <span key={j} className="tag">
                {JOB_TYPE_CONFIG[j].label}
              </span>
            ))
          ) : (
            <span className="muted small">No jobs yet: nothing is priced.</span>
          )}
        </div>
      </div>
    </div>
  );
}

type BillingAction = 'payment' | 'payout' | 'adjustment' | null;

function BillingPanel({ provider }: { provider: AdminProviderDetailDTO }) {
  const session = useSession();
  const isAdmin = session.status === 'signedIn' && session.staff.role === 'admin';
  const billing = provider.billing!;
  const [action, setAction] = useState<BillingAction>(null);
  const recent = [
    ...billing.charges.slice(0, 5).map((c) => ({
      id: c.id,
      at: c.createdAt,
      label: c.description || CHARGE_KIND_LABEL[c.kind],
      amount: c.amount,
      badge: null as null | { tone: Tone; text: string },
    })),
    ...billing.payments.slice(0, 5).map((p) => ({
      id: p.id,
      at: p.createdAt,
      label: `${PAYMENT_METHOD_LABEL[p.method]} payment · ${p.reference}`,
      amount: -p.amount,
      badge: { tone: PAYMENT_TONE[p.status], text: p.status },
    })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 6);

  return (
    <div className="card">
      <div className="card-header">
        <h2>Billing</h2>
        <Badge tone={STANDING_TONE[billing.standing]}>{BILLING_STANDING_LABEL[billing.standing]}</Badge>
      </div>
      <div className="card-body stack" style={{ gap: 14 }}>
        <div>
          <div className="muted small">{billing.balance < 0 ? 'Okoa owes them' : 'Balance owed'}</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>
            {formatMoney(Math.abs(billing.balance), billing.plan.currency)}
          </div>
        </div>
        <dl className="facts">
          <dt>Free trial</dt>
          <dd>{billing.trialEndsAt ? `Until ${formatDate(billing.trialEndsAt)}` : '—'}</dd>
          <dt>Next renewal</dt>
          <dd>{formatDate(billing.nextRenewalAt)}</dd>
          {billing.payBy ? (
            <>
              <dt>Pay by</dt>
              <dd>{formatDate(billing.payBy)}</dd>
            </>
          ) : null}
          <dt>Fees this month</dt>
          <dd>{formatMoney(billing.feesThisMonth, billing.plan.currency)}</dd>
          {billing.collectedThisMonth ? (
            <>
              <dt>Paid in the app</dt>
              <dd>{formatMoney(billing.collectedThisMonth, billing.plan.currency)} this month</dd>
            </>
          ) : null}
          <dt>Pays with ref.</dt>
          <dd>{billing.instructions.accountReference}</dd>
        </dl>

        {recent.length ? (
          <ul className="ledger">
            {recent.map((r) => (
              <li key={r.id}>
                <div>
                  <div className="small">{r.label}</div>
                  <div className="muted small">
                    {formatDate(r.at)} {r.badge ? <Badge tone={r.badge.tone}>{r.badge.text}</Badge> : null}
                  </div>
                </div>
                <span className="small" style={{ color: r.amount < 0 ? 'var(--success)' : undefined }}>
                  {r.amount < 0 ? '−' : ''}
                  {formatMoney(Math.abs(r.amount), billing.plan.currency)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        {action === 'payment' ? (
          <RecordPayment providerId={provider.id} onDone={() => setAction(null)} />
        ) : action === 'payout' ? (
          <RecordPayout
            providerId={provider.id}
            owed={-billing.balance}
            currency={billing.plan.currency}
            payoutPhone={provider.contactPhone ?? provider.ownerPhone}
            onDone={() => setAction(null)}
          />
        ) : action === 'adjustment' ? (
          <Adjust providerId={provider.id} onDone={() => setAction(null)} />
        ) : (
          <div className="row">
            {billing.balance < 0 ? (
              <button className="btn small success" onClick={() => setAction('payout')}>
                Record a payout
              </button>
            ) : null}
            <button className="btn small" onClick={() => setAction('payment')}>
              Record a payment
            </button>
            {isAdmin ? (
              <button className="btn small" onClick={() => setAction('adjustment')}>
                Adjust balance
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

function RecordPayment({ providerId, onDone }: { providerId: string; onDone: () => void }) {
  const record = useRecordPayment(providerId);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('mobile_money');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const value = Number(amount.replace(/[^\d]/g, ''));

  async function save() {
    setError(null);
    try {
      await record.mutateAsync({ amount: value, method, reference: reference.trim(), note: note.trim() || null });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="stack" style={{ gap: 10 }}>
      <strong>Record a payment received</strong>
      <div className="field">
        <label htmlFor="pay-amount">Amount (UGX)</label>
        <input
          id="pay-amount"
          className="input"
          inputMode="numeric"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="pay-method">Method</label>
        <select
          id="pay-method"
          className="select"
          value={method}
          onChange={(e) => setMethod(e.target.value as PaymentMethod)}
        >
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {PAYMENT_METHOD_LABEL[m]}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="pay-ref">Transaction reference</label>
        <input id="pay-ref" className="input" value={reference} onChange={(e) => setReference(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="pay-note">Note (optional)</label>
        <input id="pay-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {error ? <Notice tone="danger" title={error} /> : null}
      <div className="row">
        <button className="btn small" onClick={onDone}>
          Cancel
        </button>
        <button
          className="btn small success"
          disabled={value < 100 || reference.trim().length < 3 || record.isPending}
          onClick={() => void save()}
        >
          Record payment
        </button>
      </div>
    </div>
  );
}

function Adjust({ providerId, onDone }: { providerId: string; onDone: () => void }) {
  const adjust = useAdjustBalance(providerId);
  const [amount, setAmount] = useState('');
  const [credit, setCredit] = useState(true);
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const value = Number(amount.replace(/[^\d]/g, ''));

  async function save() {
    setError(null);
    try {
      await adjust.mutateAsync({ amount: credit ? -value : value, description: description.trim() });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="stack" style={{ gap: 10 }}>
      <strong>Adjust balance</strong>
      <div className="row">
        <label className="row small">
          <input type="radio" checked={credit} onChange={() => setCredit(true)} /> Credit the partner
        </label>
        <label className="row small">
          <input type="radio" checked={!credit} onChange={() => setCredit(false)} /> Add a charge
        </label>
      </div>
      <div className="field">
        <label htmlFor="adj-amount">Amount (UGX)</label>
        <input
          id="adj-amount"
          className="input"
          inputMode="numeric"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="adj-desc">Reason, shown to the partner</label>
        <input
          id="adj-desc"
          className="input"
          placeholder="e.g. Refund of fee on cancelled job OK-4821"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      {error ? <Notice tone="danger" title={error} /> : null}
      <div className="row">
        <button className="btn small" onClick={onDone}>
          Cancel
        </button>
        <button
          className="btn small primary"
          disabled={!value || description.trim().length < 3 || adjust.isPending}
          onClick={() => void save()}
        >
          Save adjustment
        </button>
      </div>
    </div>
  );
}

function ReviewChecklist() {
  return (
    <div className="card">
      <div className="card-header">
        <h2>Before you approve</h2>
      </div>
      <div className="card-body">
        <ol className="checklist">
          <li>The owner’s name matches on the National ID and the trading licence.</li>
          <li>Licences are current, for this business, and for the address given.</li>
          <li>Premises photo shows signage matching the business name.</li>
          <li>The map pin is at the premises (check the address on the map).</li>
          <li>Call the account phone to confirm the owner applied.</li>
        </ol>
      </div>
    </div>
  );
}

function AuditTrail({ provider }: { provider: AdminProviderDetailDTO }) {
  return (
    <div className="card">
      <div className="card-header">
        <h2>History</h2>
      </div>
      <div className="card-body">
        {provider.audit.length ? (
          <ul className="timeline">
            {provider.audit.map((a) => (
              <li key={a.id}>
                <span className="dot" />
                <div>
                  <div>
                    <strong>{auditLabel(a.action, a.documentType)}</strong>{' '}
                    <span className="muted">by {a.actorName}</span>
                  </div>
                  {a.note ? <div className="small">{a.note}</div> : null}
                  <div className="muted small">{formatDateTime(a.createdAt)}</div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No activity yet.</p>
        )}
      </div>
    </div>
  );
}
