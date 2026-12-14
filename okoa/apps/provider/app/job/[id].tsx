import {
  AmountField,
  Avatar,
  Button,
  callNumber,
  Card,
  colors,
  Divider,
  errorMessage,
  Icon,
  Map,
  Notice,
  openDirections,
  openWhatsApp,
  Pill,
  PriceLines,
  radius,
  Row,
  shadow,
  space,
  Stars,
  Text,
  useSocketEvent,
  useWatchRequest,
  type MapMarker,
} from '@okoa/mobile';
import {
  billLines,
  ASSIGNED_REQUEST_STATUSES,
  canProviderCancel,
  distanceMeters,
  formatDistance,
  formatEta,
  formatMoney,
  formatPhone,
  ISSUE_LABEL,
  isActiveRequest,
  JOB_TYPE_CONFIG,
  nextProviderStatus,
  providerActionLabel,
  providerStatusLabel,
  ROAD_DISTANCE_FACTOR,
  type LatLng,
  type ServiceRequestDTO,
} from '@okoa/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { keys, useAdvanceJob, useCancelJob, useConfirmCash, useJob, useSendBill } from '@/api';
import { ActionSheet } from '@/components/ActionSheet';
import { JOB_STATUS_TONE } from '@/components/JobCard';
import { QuoteBox } from '@/components/OfferCard';
import { usePosition } from '@/location';

type Step = 'en_route' | 'arrived' | 'in_progress' | 'completed';

export default function JobScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const qc = useQueryClient();
  const query = useJob(id);
  const job = query.data;
  const me = usePosition((s) => s.position);
  const [customerLive, setCustomerLive] = useState<LatLng | null>(null);
  const active = job ? isActiveRequest(job.status) : false;

  useWatchRequest(active ? id : null);

  useSocketEvent('request:updated', (next) => {
    if (next.id !== id) return;
    qc.setQueryData(keys.job(id), next);
    void qc.invalidateQueries({ queryKey: ['jobs'] });
  });

  useSocketEvent('request:location', (ping) => {
    if (ping.requestId === id && ping.role === 'customer') setCustomerLive({ lat: ping.lat, lng: ping.lng });
  });

  const customerAt = customerLive ?? job?.customer?.location ?? job?.pickup.location ?? null;

  const markers = useMemo<MapMarker[]>(() => {
    if (!job) return [];
    const list: MapMarker[] = [];
    if (customerAt) list.push({ id: 'customer', coordinate: customerAt, kind: 'pickup', title: 'Customer' });
    if (job.dropoff) list.push({ id: 'dropoff', coordinate: job.dropoff.location, kind: 'dropoff', title: 'Drop-off' });
    if (me && active) list.push({ id: 'me', coordinate: me, kind: 'provider', icon: 'navigate', title: 'You' });
    return list;
  }, [job, customerAt, me, active]);

  if (!job) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        {query.error ? (
          <Text color={colors.muted}>{errorMessage(query.error)}</Text>
        ) : (
          <ActivityIndicator color={colors.brand} />
        )}
      </View>
    );
  }

  const towing = job.service === 'tow' && job.status === 'in_progress';
  const target = towing && job.dropoff ? job.dropoff.location : customerAt;
  const toTarget = me && target ? distanceMeters(me, target) * ROAD_DISTANCE_FACTOR : null;
  const assigned = ASSIGNED_REQUEST_STATUSES.includes(job.status);

  return (
    <View style={styles.root}>
      <Map
        style={{ height: Math.round(height * 0.4) }}
        markers={markers}
        fitToMarkers
        showsUserLocation={false}
        bottomInset={radius.xl}
      />

      <ScrollView
        style={[styles.panel, { marginTop: -radius.xl }]}
        contentContainerStyle={{ padding: space.lg, gap: space.lg, paddingBottom: insets.bottom + space.xxl }}
      >
        <View style={{ gap: space.xs }}>
          <Pill label={JOB_TYPE_CONFIG[job.job].label} tone={JOB_STATUS_TONE[job.status]} />
          <Text variant="title">{providerStatusLabel(job.status, job.service)}</Text>
          {toTarget !== null && (job.status === 'accepted' || job.status === 'en_route' || towing) ? (
            <Text color={colors.muted}>
              {towing ? 'Drop-off is ' : 'Customer is '}
              <Text variant="bodyStrong">{formatDistance(toTarget)}</Text> away · about {formatEta(toTarget)}
            </Text>
          ) : null}
        </View>

        {assigned ? <CustomerCard job={job} target={target} towing={towing} /> : null}
        {assigned && job.quote ? <QuoteBox quote={job.quote} locked /> : null}
        {assigned ? <NextStep job={job} /> : null}
        {job.status === 'completed' ? <Summary job={job} /> : null}
        {job.status === 'cancelled' ? (
          <Notice
            tone="neutral"
            title="This job was cancelled"
            body={job.cancelReason ?? 'You do not need to go to the customer.'}
          />
        ) : null}

        <Details job={job} />

        {canProviderCancel(job.status) ? <CancelJob id={job.id} /> : null}
      </ScrollView>

      <View style={[styles.topBar, { top: insets.top + space.sm }]}>
        <Pressable
          style={styles.round}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          accessibilityLabel="Back"
        >
          <Icon name="chevron-back" size={22} />
        </Pressable>
        <View style={styles.codePill}>
          <Text variant="label">{job.code}</Text>
        </View>
      </View>
    </View>
  );
}

function CustomerCard({ job, target, towing }: { job: ServiceRequestDTO; target: LatLng | null; towing: boolean }) {
  const customer = job.customer;
  const name = customer?.name ?? 'Customer';
  return (
    <Card style={{ gap: space.lg }}>
      <Row gap={space.md}>
        <Avatar name={name} size={48} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="heading">{name}</Text>
          <Text variant="caption" color={colors.muted}>
            {customer ? formatPhone(customer.phone) : ''}
          </Text>
        </View>
      </Row>
      <Row gap={space.sm}>
        {customer ? (
          <>
            <Button
              title="Call"
              icon="call"
              size="md"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={() => callNumber(customer.phone)}
            />
            <Button
              title="WhatsApp"
              icon="logo-whatsapp"
              size="md"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={() => openWhatsApp(customer.phone, `Hello, I’m your Okoa provider for request ${job.code}.`)}
            />
          </>
        ) : null}
      </Row>
      {target ? (
        <Button
          title={towing ? 'Directions to drop-off' : 'Directions to customer'}
          icon="navigate"
          variant="dark"
          onPress={() => void openDirections(target, towing ? 'Drop-off' : name)}
        />
      ) : null}
    </Card>
  );
}

function NextStep({ job }: { job: ServiceRequestDTO }) {
  const advance = useAdvanceJob(job.id);
  const next = nextProviderStatus(job.status) as Step | null;
  const label = providerActionLabel(job.status, job.service);
  const [error, setError] = useState<string | null>(null);
  if (!next || !label) return null;

  const billable = job.status === 'arrived' || job.status === 'in_progress';
  const finishing = next === 'completed';
  const paid = !!job.bill?.paidAt;

  async function go() {
    if (!next) return;
    setError(null);
    try {
      await advance.mutateAsync(next);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <View style={{ gap: space.md }}>
      {billable ? <BillCard job={job} /> : null}
      {error ? <Notice tone="danger" title={error} /> : null}
      <Button
        title={label}
        onPress={go}
        loading={advance.isPending}
        disabled={finishing && !paid}
        variant={billable && !paid && !finishing ? 'secondary' : 'primary'}
      />
      {finishing && !paid ? (
        <Text variant="caption" color={colors.muted} align="center">
          You can complete the job once the customer has paid.
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Billing the customer on site. Fixed-price jobs are billed at the price the
 * provider accepted; repairs at the diagnosis fee plus the repair agreed after
 * diagnosis. The bill can be corrected until the customer pays.
 */
function BillCard({ job }: { job: ServiceRequestDTO }) {
  const send = useSendBill(job.id);
  const cash = useConfirmCash(job.id);
  const quote = job.quote;
  const fixed = quote?.mode === 'fixed';
  const bill = job.bill;
  const [editing, setEditing] = useState(!bill);
  const diagnosis = !fixed && quote ? quote.amount : 0;
  const [repair, setRepair] = useState<number | undefined>(bill ? bill.amount - diagnosis : undefined);
  const [error, setError] = useState<string | null>(null);

  async function sendBill() {
    setError(null);
    try {
      await send.mutateAsync(fixed ? undefined : repair);
      setEditing(false);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function cashReceived() {
    setError(null);
    try {
      await cash.mutateAsync();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (bill?.paidAt) {
    const inApp = bill.method === 'mobile_money';
    return (
      <Notice
        tone="success"
        title={`${inApp ? 'Paid in the app' : 'Paid in cash'}, ${formatMoney(bill.amount, job.currency)}`}
        body={inApp ? 'Okoa holds the money and pays it to you with your next payout.' : 'You can complete the job.'}
      />
    );
  }

  if (!bill || editing) {
    return (
      <Card style={{ gap: space.md }}>
        <View style={{ gap: 2 }}>
          <Text variant="heading">{bill ? 'Change the bill' : 'Bill the customer'}</Text>
          <Text variant="caption" color={colors.muted}>
            {fixed
              ? 'Your fixed price. The customer pays it in the app or in cash.'
              : quote
                ? `Your diagnosis fee of ${formatMoney(quote.amount, quote.currency)} plus the repair price you agreed. Enter 0 if the customer only wanted the diagnosis.`
                : 'Enter the price you agreed with the customer.'}
          </Text>
        </View>
        {fixed && quote ? (
          <PriceLines lines={quote.lines} currency={quote.currency} />
        ) : (
          <>
            <AmountField label="Repair price agreed" value={repair} onChange={setRepair} currency={job.currency} />
            <PriceLines
              lines={billLines(quote, diagnosis + (repair ?? 0))}
              total={diagnosis + (repair ?? 0)}
              currency={job.currency}
            />
          </>
        )}
        {error ? <Notice tone="danger" title={error} /> : null}
        <Row gap={space.sm}>
          {bill ? (
            <Button title="Keep" variant="secondary" size="md" style={{ flex: 1 }} onPress={() => setEditing(false)} />
          ) : null}
          <Button
            title={fixed && quote ? `Send bill for ${formatMoney(quote.amount, quote.currency)}` : 'Send bill'}
            icon="receipt-outline"
            variant="dark"
            size="md"
            style={{ flex: 2 }}
            loading={send.isPending}
            disabled={!fixed && (repair === undefined || repair < 0)}
            onPress={() => void sendBill()}
          />
        </Row>
      </Card>
    );
  }

  const payment = bill.payment;
  const approving = payment?.status === 'pending';
  let status: { tone: 'info' | 'warning'; text: string };
  if (approving) status = { tone: 'info', text: 'The customer is approving the payment on their phone.' };
  else if (bill.method === 'cash') status = { tone: 'info', text: 'The customer is paying you in cash.' };
  else if (payment?.status === 'failed') {
    status = { tone: 'warning', text: `Their payment did not go through. ${payment.failureReason ?? ''}`.trim() };
  } else status = { tone: 'info', text: 'Waiting for the customer to pay in the app or in cash.' };

  return (
    <Card style={{ gap: space.md }}>
      <Row justify="space-between" align="flex-end">
        <View style={{ gap: 2 }}>
          <Text variant="micro" color={colors.muted}>
            BILL SENT
          </Text>
          <Text variant="title">{formatMoney(bill.amount, job.currency)}</Text>
        </View>
        {approving ? <ActivityIndicator color={colors.brand} /> : null}
      </Row>
      {bill.lines.length > 1 ? <PriceLines lines={bill.lines} currency={job.currency} /> : null}
      <Notice tone={status.tone} title={status.text} />
      {error ? <Notice tone="danger" title={error} /> : null}
      <Button
        title="I’ve received the cash"
        icon="cash-outline"
        size="md"
        loading={cash.isPending}
        disabled={approving}
        onPress={() => void cashReceived()}
      />
      {!fixed && !approving ? (
        <Button title="Change the amount" variant="ghost" size="md" onPress={() => setEditing(true)} />
      ) : null}
    </Card>
  );
}

function Summary({ job }: { job: ServiceRequestDTO }) {
  const inApp = job.bill?.method === 'mobile_money';
  const pairing = JOB_TYPE_CONFIG[job.job].pricing === 'estimate';
  return (
    <Card style={{ gap: space.md }}>
      <Row justify="space-between">
        <Text color={colors.muted}>{inApp ? 'Paid in the app' : 'Paid in cash'}</Text>
        <Text variant="title">{formatMoney(job.finalAmount ?? 0, job.currency)}</Text>
      </Row>
      {job.serviceFee ? (
        <Row justify="space-between" gap={space.md}>
          <Text variant="caption" color={colors.muted} style={{ flex: 1 }}>
            {pairing ? 'Okoa pairing fee, added to your account' : 'Okoa service fee, added to your account'}
          </Text>
          <Text variant="caption" color={colors.inkSoft}>
            {formatMoney(job.serviceFee, job.currency)}
          </Text>
        </Row>
      ) : null}
      {inApp ? (
        <Text variant="caption" color={colors.muted}>
          Okoa collected this for you. It is paid out to you, less fees, from your Okoa account.
        </Text>
      ) : null}
      <Divider />
      {job.rating ? (
        <View style={{ gap: space.xs }}>
          <Row gap={space.sm}>
            <Stars value={job.rating.score} size={18} />
            <Text variant="bodyStrong">Customer rating</Text>
          </Row>
          {job.rating.comment ? <Text color={colors.inkSoft}>“{job.rating.comment}”</Text> : null}
        </View>
      ) : (
        <Text variant="caption" color={colors.muted}>
          The customer has not rated this job yet.
        </Text>
      )}
    </Card>
  );
}

function Details({ job }: { job: ServiceRequestDTO }) {
  const rows: [string, string][] = [];
  if (job.issue) rows.push(['Problem', ISSUE_LABEL[job.issue]]);
  if (job.fuel) rows.push(['Order', `${job.fuel.litres} L of ${job.fuel.fuelType}`]);
  if (job.vehicle) {
    const colour = job.vehicle.color ? ` · ${job.vehicle.color}` : '';
    rows.push(['Vehicle', `${job.vehicle.make} ${job.vehicle.model} · ${job.vehicle.plate}${colour}`]);
  }
  rows.push(['Pickup', job.pickup.address ?? 'Pinned on the map']);
  if (job.dropoff) rows.push(['Drop-off', job.dropoff.address ?? 'Pinned on the map']);
  if (job.notes) rows.push(['Notes', job.notes]);
  if (job.quote && job.status !== 'completed') {
    rows.push([
      'Price',
      job.quote.mode === 'fixed'
        ? `${formatMoney(job.quote.amount, job.quote.currency)}, fixed`
        : `Diagnosis ${formatMoney(job.quote.amount, job.quote.currency)}, repair agreed on site`,
    ]);
  }
  if (job.serviceFee && job.status !== 'completed' && JOB_TYPE_CONFIG[job.job].pricing === 'estimate') {
    rows.push([
      'Okoa fee',
      `${formatMoney(job.serviceFee, job.currency)} pairing fee, added to your account. No fee on the repair price.`,
    ]);
  }

  return (
    <Card style={{ gap: space.md }}>
      {rows.map(([label, value]) => (
        <Row key={label} align="flex-start" gap={space.lg}>
          <Text variant="caption" color={colors.muted} style={{ width: 72 }}>
            {label}
          </Text>
          <Text style={{ flex: 1 }}>{value}</Text>
        </Row>
      ))}
    </Card>
  );
}

const CANCEL_REASONS = [
  'My vehicle broke down',
  'I can’t reach the customer',
  'The location is unreachable',
  'The job needs different equipment',
  'Personal emergency',
];

function CancelJob({ id }: { id: string }) {
  const cancel = useCancelJob(id);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = (reason: string) => {
    setError(null);
    cancel.mutateAsync(reason).catch((err) => setError(errorMessage(err)));
  };

  return (
    <View style={{ gap: space.sm }}>
      {error ? <Notice tone="danger" title={error} /> : null}
      <Button
        title="Can’t complete this job"
        variant="ghost"
        loading={cancel.isPending}
        onPress={() => setOpen(true)}
      />
      <Text variant="caption" color={colors.subtle} align="center">
        Cancelling hands the job to the next nearest provider and affects your acceptance rate.
      </Text>
      <ActionSheet
        visible={open}
        title="Why can’t you complete it?"
        message="The customer is told and we find someone else straight away."
        options={CANCEL_REASONS.map((reason) => ({
          label: reason,
          icon: 'close-circle-outline' as const,
          destructive: true,
          onPress: () => run(reason),
        }))}
        onClose={() => setOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  topBar: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.raised,
  },
  codePill: {
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    ...shadow.raised,
  },
  panel: {
    flex: 1,
    backgroundColor: colors.canvas,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
  },
});
