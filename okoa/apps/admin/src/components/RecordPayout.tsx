import { formatMoney, formatPhone, PAYMENT_METHOD_LABEL, PAYMENT_METHODS, type PaymentMethod } from '@okoa/shared';
import { useState } from 'react';
import { errorMessage } from '../api';
import { useRecordPayout } from '../queries';
import { Notice } from './ui';

interface Props {
  providerId: string;
  /** What Okoa owes the partner: the most that can be paid out. */
  owed: number;
  currency: string;
  payoutPhone: string | null;
  onDone: () => void;
}

export function RecordPayout({ providerId, owed, currency, payoutPhone, onDone }: Props) {
  const record = useRecordPayout(providerId);
  const [amount, setAmount] = useState(String(owed));
  const [method, setMethod] = useState<PaymentMethod>('mobile_money');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const value = Number(amount.replace(/[^\d]/g, ''));
  const id = (field: string) => `payout-${providerId}-${field}`;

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
      <div>
        <strong>Record a payout</strong>
        <div className="muted small">
          Send the money first, then record it here. Okoa owes {formatMoney(owed, currency)}
          {payoutPhone ? `; the partner’s payout number is ${formatPhone(payoutPhone)}` : ''}.
        </div>
      </div>
      <div className="field">
        <label htmlFor={id('amount')}>Amount sent ({currency})</label>
        <input
          id={id('amount')}
          className="input"
          inputMode="numeric"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={id('method')}>Sent by</label>
        <select
          id={id('method')}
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
        <label htmlFor={id('ref')}>Transaction reference</label>
        <input id={id('ref')} className="input" value={reference} onChange={(e) => setReference(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor={id('note')}>Note (optional)</label>
        <input id={id('note')} className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {error ? <Notice tone="danger" title={error} /> : null}
      <div className="row">
        <button className="btn small" onClick={onDone}>
          Cancel
        </button>
        <button
          className="btn small success"
          disabled={value < 100 || value > owed || reference.trim().length < 3 || record.isPending}
          onClick={() => void save()}
        >
          Record payout
        </button>
      </div>
    </div>
  );
}
