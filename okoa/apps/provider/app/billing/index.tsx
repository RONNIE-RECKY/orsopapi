import {
  Button,
  Card,
  colors,
  Divider,
  EmptyState,
  errorMessage,
  formatDate,
  Notice,
  Pill,
  Row,
  Screen,
  SectionTitle,
  Segmented,
  space,
  Text,
  type Tone,
} from '@okoa/mobile';
import {
  BILLING_STANDING_LABEL,
  CHARGE_KIND_LABEL,
  formatMoney,
  PAYMENT_METHOD_LABEL,
  type BillingStanding,
  type BillingSummaryDTO,
  type PaymentStatus,
} from '@okoa/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useBilling } from '@/api';

const STANDING_TONE: Record<BillingStanding, Tone> = {
  trial: 'brand',
  active: 'success',
  due: 'warning',
  overdue: 'danger',
};

const PAYMENT_TONE: Record<PaymentStatus, Tone> = { pending: 'warning', confirmed: 'success', failed: 'danger' };
const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: 'Awaiting confirmation',
  confirmed: 'Confirmed',
  failed: 'Not received',
};

export default function Billing() {
  const billing = useBilling();
  const data = billing.data;

  if (!data) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas }}>
        {billing.error ? (
          <Text color={colors.muted}>{errorMessage(billing.error)}</Text>
        ) : (
          <ActivityIndicator color={colors.brand} />
        )}
      </View>
    );
  }

  return (
    <Screen refreshing={billing.isRefetching} onRefresh={() => void billing.refetch()} contentStyle={{ gap: space.xl }}>
      <Balance summary={data} />
      <Plan summary={data} />
      <History summary={data} />
    </Screen>
  );
}

function Balance({ summary }: { summary: BillingSummaryDTO }) {
  const { standing, balance, plan } = summary;
  const owes = balance > 0;
  const owed = balance < 0;
  const pending = summary.payments.filter((p) => p.status === 'pending').reduce((sum, p) => sum + p.amount, 0);

  let note: string | null = null;
  if (standing === 'trial' && summary.trialEndsAt) {
    note = `Your free trial ends on ${formatDate(summary.trialEndsAt)}. Service fees still apply to completed work.`;
  } else if (owes && summary.payBy) {
    note =
      standing === 'overdue'
        ? 'You are not receiving jobs or orders until this balance is paid.'
        : `Pay by ${formatDate(summary.payBy)} to keep receiving jobs and orders.`;
  } else if (owed) {
    note = 'Money customers paid in the app, less Okoa’s fees. Our finance team sends it to your mobile money number.';
  } else if (summary.nextRenewalAt) {
    note = `Next subscription on ${formatDate(summary.nextRenewalAt)}.`;
  }

  return (
    <Card style={{ gap: space.lg }}>
      <Row justify="space-between">
        <Text color={colors.muted}>{owes ? 'Balance due' : owed ? 'Okoa owes you' : 'Balance'}</Text>
        <Pill label={BILLING_STANDING_LABEL[standing]} tone={STANDING_TONE[standing]} />
      </Row>
      <Text variant="display">{formatMoney(Math.abs(balance), plan.currency)}</Text>
      {note ? (
        <Text variant="caption" color={standing === 'overdue' ? colors.danger : colors.muted}>
          {note}
        </Text>
      ) : null}
      {pending ? (
        <Notice
          tone="info"
          title={`${formatMoney(pending, plan.currency)} awaiting confirmation`}
          body="Our finance team confirms mobile money payments, usually within one working day."
        />
      ) : null}
      {owed ? null : (
        <Button
          title={owes ? 'Pay now' : 'Pay in advance'}
          variant={owes ? 'primary' : 'secondary'}
          icon="phone-portrait-outline"
          onPress={() => router.push('/billing/pay')}
        />
      )}
    </Card>
  );
}

function Plan({ summary }: { summary: BillingSummaryDTO }) {
  const { plan } = summary;
  const rows: [string, string][] = [
    ['Monthly subscription', formatMoney(plan.monthlyFee, plan.currency)],
    ['Service fee per fixed-price job', `${plan.serviceFeePercent}% of the price`],
    ['Pairing fee per breakdown repair', formatMoney(plan.pairingFee, plan.currency)],
    ['Service fee per shop order', `${plan.orderFeePercent}% of the items`],
    ['Fees this month', formatMoney(summary.feesThisMonth, plan.currency)],
  ];
  if (summary.collectedThisMonth) {
    rows.push(['Paid to you in the app this month', formatMoney(summary.collectedThisMonth, plan.currency)]);
  }
  return (
    <View>
      <SectionTitle>Your plan</SectionTitle>
      <Card style={{ gap: space.md }}>
        {rows.map(([label, value], i) => (
          <View key={label} style={{ gap: space.md }}>
            {i ? <Divider /> : null}
            <Row justify="space-between" gap={space.lg}>
              <Text color={colors.inkSoft}>{label}</Text>
              <Text variant="bodyStrong">{value}</Text>
            </Row>
          </View>
        ))}
        <Text variant="caption" color={colors.muted}>
          Customers pay in the app or in cash. Money paid in the app is held by Okoa and paid out to you, less fees.
          Fuel itself is not charged a fee, only your delivery fee. Unpaid balances pause your account {plan.graceDays}{' '}
          days after they fall due.
        </Text>
      </Card>
    </View>
  );
}

type Tab = 'charges' | 'payments';

function History({ summary }: { summary: BillingSummaryDTO }) {
  const [tab, setTab] = useState<Tab>('charges');
  const currency = summary.plan.currency;

  return (
    <View style={{ gap: space.md }}>
      <Segmented<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'charges', label: 'Charges' },
          { value: 'payments', label: 'Payments' },
        ]}
      />
      {tab === 'charges' ? (
        summary.charges.length ? (
          <Card padded={false}>
            {summary.charges.map((c, i) => (
              <View key={c.id}>
                {i ? <Divider inset={16} /> : null}
                <Row justify="space-between" gap={space.md} style={{ padding: space.lg }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {c.description || CHARGE_KIND_LABEL[c.kind]}
                    </Text>
                    <Text variant="caption" color={colors.muted}>
                      {[formatDate(c.createdAt), c.reference].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <Text variant="bodyStrong" color={c.amount < 0 ? colors.success : colors.ink}>
                    {c.amount < 0 ? '−' : ''}
                    {formatMoney(Math.abs(c.amount), currency)}
                  </Text>
                </Row>
              </View>
            ))}
          </Card>
        ) : (
          <EmptyState
            icon="receipt-outline"
            art="wallet"
            title="No charges yet"
            body="Subscriptions, service fees, money collected for you and payouts appear here."
          />
        )
      ) : summary.payments.length ? (
        <Card padded={false}>
          {summary.payments.map((p, i) => (
            <View key={p.id}>
              {i ? <Divider inset={16} /> : null}
              <Row justify="space-between" gap={space.md} style={{ padding: space.lg }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text variant="bodyStrong">{formatMoney(p.amount, currency)}</Text>
                  <Text variant="caption" color={colors.muted}>
                    {PAYMENT_METHOD_LABEL[p.method]} · {formatDate(p.createdAt)} · {p.reference}
                  </Text>
                  {p.status === 'failed' && p.note ? (
                    <Text variant="caption" color={colors.danger}>
                      {p.note}
                    </Text>
                  ) : null}
                </View>
                <Pill label={PAYMENT_STATUS_LABEL[p.status]} tone={PAYMENT_TONE[p.status]} />
              </Row>
            </View>
          ))}
        </Card>
      ) : (
        <EmptyState
          icon="wallet-outline"
          art="wallet"
          title="No payments yet"
          body="Payments you make to Okoa appear here."
        />
      )}
    </View>
  );
}
