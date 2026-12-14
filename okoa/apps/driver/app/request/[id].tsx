import {
  Avatar,
  Button,
  callNumber,
  Card,
  colors,
  confirm,
  Divider,
  errorMessage,
  Icon,
  Map,
  Notice,
  notify,
  openWhatsApp,
  Pulse,
  Pill,
  PriceLines,
  radius,
  Row,
  sendLocation,
  ServiceIcon,
  shadow,
  space,
  StarInput,
  Stars,
  Text,
  TextField,
  useAuth,
  useSocketEvent,
  useWatchRequest,
  VerifiedBadge,
  type MapMarker,
} from '@okoa/mobile';
import {
  ASSIGNED_REQUEST_STATUSES,
  canCustomerCancel,
  customerStatusLabel,
  distanceMeters,
  formatDistance,
  formatEta,
  formatMoney,
  formatPhone,
  formatPriceRange,
  isActiveRequest,
  ISSUE_LABEL,
  jobTitle,
  PROVIDER_TYPE_CONFIG,
  SERVICE_KIND_CONFIG,
  type LatLng,
  type MobilePaymentDTO,
  type ServiceRequestDTO,
} from '@okoa/shared';
import { useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  keys,
  useCancelRequest,
  usePayBill,
  usePayment,
  useRateRequest,
  useRetryServiceFee,
  useServiceRequest,
} from '@/api';
import { STATUS_TONE } from '@/components/RequestCard';
import { Timeline } from '@/components/Timeline';

export default function TrackRequest() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const qc = useQueryClient();
  const [providerLive, setProviderLive] = useState<LatLng | null>(null);

  const query = useServiceRequest(id, true);
  const request = query.data;
  const active = request ? isActiveRequest(request.status) : false;
  const assigned = request ? ASSIGNED_REQUEST_STATUSES.includes(request.status) : false;

  useWatchRequest(active ? id : null);

  useSocketEvent('request:updated', (next) => {
    if (next.id !== id) return;
    qc.setQueryData(keys.request(id), next);
    void qc.invalidateQueries({ queryKey: keys.activeRequest });
    if (!isActiveRequest(next.status)) void qc.invalidateQueries({ queryKey: keys.history });
  });

  useSocketEvent('request:location', (ping) => {
    if (ping.requestId === id && ping.role === 'provider') setProviderLive({ lat: ping.lat, lng: ping.lng });
  });

  useShareLocationWhile(assigned);

  const providerAt = providerLive ?? request?.provider?.location ?? null;

  const markers = useMemo<MapMarker[]>(() => {
    if (!request) return [];
    const list: MapMarker[] = [{ id: 'pickup', coordinate: request.pickup.location, kind: 'pickup', title: 'You' }];
    if (request.dropoff) list.push({ id: 'dropoff', coordinate: request.dropoff.location, kind: 'dropoff' });
    if (providerAt && assigned) {
      list.push({
        id: 'provider',
        coordinate: providerAt,
        kind: 'provider',
        title: request.provider?.businessName,
      });
    }
    return list;
  }, [request, providerAt, assigned]);

  if (!request) {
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

  const mapHeight = Math.round(height * 0.42);
  const approach = providerAt ? distanceMeters(providerAt, request.pickup.location) : null;

  return (
    <View style={styles.root}>
      <Map
        style={{ height: mapHeight }}
        markers={markers}
        fitToMarkers
        showsUserLocation={false}
        bottomInset={radius.xl}
      />

      <ScrollView
        style={[styles.panel, { marginTop: -radius.xl }]}
        contentContainerStyle={{ padding: space.lg, gap: space.lg, paddingBottom: insets.bottom + space.xxl }}
      >
        <StatusHeader request={request} approachMeters={approach} />

        {request.status === 'searching' ? <Searching request={request} /> : null}
        {request.provider && (assigned || request.status === 'completed') ? <ProviderCard request={request} /> : null}
        {assigned && request.customerFee ? <ServiceFee request={request} /> : null}
        {assigned && request.bill ? <Bill request={request} /> : null}
        {assigned && request.quote && !request.bill ? <AgreedPrice request={request} /> : null}
        {request.status === 'completed' ? <Completed request={request} /> : null}
        {request.status === 'expired' || request.status === 'cancelled' ? <Ended request={request} /> : null}

        {request.status !== 'expired' && request.status !== 'cancelled' ? (
          <Card>
            <Timeline status={request.status} service={request.service} events={request.events} />
          </Card>
        ) : null}

        <Details request={request} />

        {canCustomerCancel(request.status) && request.status !== 'searching' ? <CancelButton id={request.id} /> : null}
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
          <Text variant="label">{request.code}</Text>
        </View>
      </View>
    </View>
  );
}

/** While a provider is assigned, keep them updated if the driver walks somewhere safer. */
function useShareLocationWhile(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== 'granted' || cancelled) return;
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 20_000, distanceInterval: 25 },
        (pos) => sendLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      );
    })().catch(() => undefined);
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [enabled]);
}

/** The price the provider accepted at, so there are no surprises when they arrive. */
function AgreedPrice({ request }: { request: ServiceRequestDTO }) {
  const quote = request.quote!;
  const fixed = quote.mode === 'fixed';
  return (
    <Card style={{ gap: space.md }}>
      <Row justify="space-between">
        <Text variant="micro" color={colors.muted}>
          {fixed ? 'AGREED PRICE' : 'DIAGNOSIS FEE'}
        </Text>
        <Text variant="heading">{formatMoney(quote.amount, quote.currency)}</Text>
      </Row>
      {fixed && quote.lines.length > 1 ? <PriceLines lines={quote.lines} currency={quote.currency} /> : null}
      <Text variant="caption" color={colors.muted}>
        {fixed
          ? 'This price is fixed. Pay in the app or in cash when the job is done.'
          : 'This garage’s fee to come to you and find the fault. You agree the repair price with them; the bill is this fee plus the repair.'}
      </Text>
    </Card>
  );
}

/**
 * Polls a payment while it waits for approval and refreshes the request once
 * it settles. The socket usually gets there first; this covers a dropped one.
 */
function useFollowPayment(requestId: string, payment: MobilePaymentDTO | null | undefined) {
  const qc = useQueryClient();
  const pending = payment?.status === 'pending';
  const latest = usePayment(pending ? payment.id : null);
  const settled = pending && latest.data && latest.data.status !== 'pending';
  useEffect(() => {
    if (settled) void qc.invalidateQueries({ queryKey: keys.request(requestId) });
  }, [settled, qc, requestId]);
}

/** The number to pay from: the account's own, unless the driver types another. */
function PayerPhone({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const own = useAuth((s) => s.user?.phone ?? '');
  const [editing, setEditing] = useState(false);
  if (!editing) {
    return (
      <Row justify="space-between" gap={space.md}>
        <Text variant="caption" color={colors.muted} style={{ flex: 1 }}>
          Mobile money from {formatPhone(value || own)}
        </Text>
        <Text variant="label" color={colors.brand} onPress={() => setEditing(true)}>
          Use another number
        </Text>
      </Row>
    );
  }
  return (
    <TextField
      label="Mobile money number"
      value={value}
      onChangeText={onChange}
      keyboardType="phone-pad"
      placeholder={formatPhone(own)}
      maxLength={20}
    />
  );
}

/** The driver's flat fee for a breakdown, asked for on their phone when a mechanic accepts. */
function ServiceFee({ request }: { request: ServiceRequestDTO }) {
  const fee = request.customerFee!;
  const retry = useRetryServiceFee(request.id);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const payment = fee.payment;
  useFollowPayment(request.id, payment);
  const amount = formatMoney(fee.amount, request.currency);

  if (payment?.status === 'successful') {
    return (
      <Row gap={space.sm} style={styles.feeRow}>
        <Icon name="checkmark-circle" size={18} color={colors.success} />
        <Text variant="caption" color={colors.inkSoft} style={{ flex: 1 }}>
          Okoa service fee of {amount} paid · {payment.reference}
        </Text>
      </Row>
    );
  }

  async function payAgain() {
    setError(null);
    try {
      await retry.mutateAsync(phone.trim() || undefined);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (payment?.status === 'pending') {
    return (
      <Card style={{ gap: space.sm }}>
        <Row gap={space.md}>
          <ActivityIndicator color={colors.brand} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="bodyStrong">Approve the {amount} service fee</Text>
            <Text variant="caption" color={colors.muted}>
              Check {formatPhone(payment.phone)} and enter your mobile money PIN. Your mechanic is already on the way.
            </Text>
          </View>
        </Row>
      </Card>
    );
  }

  return (
    <Card style={{ gap: space.md }}>
      <View style={{ gap: 2 }}>
        <Text variant="bodyStrong">Okoa service fee, {amount}</Text>
        <Text variant="caption" color={payment ? colors.danger : colors.muted}>
          {payment
            ? (payment.failureReason ?? 'The payment did not go through.')
            : 'Charged now that a mechanic is paired with you. It is not refunded if you cancel from here.'}
        </Text>
      </View>
      <PayerPhone value={phone} onChange={setPhone} />
      {error ? <Notice tone="danger" title={error} /> : null}
      <Button
        title={payment ? 'Try again' : `Pay ${amount}`}
        size="md"
        loading={retry.isPending}
        onPress={() => void payAgain()}
      />
    </Card>
  );
}

/** The provider's bill, paid in the app or handed over in cash. */
function Bill({ request }: { request: ServiceRequestDTO }) {
  const bill = request.bill!;
  const pay = usePayBill(request.id);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const payment = bill.payment;
  useFollowPayment(request.id, payment);
  const amount = formatMoney(bill.amount, request.currency);
  const business = request.provider?.businessName ?? 'your provider';

  async function choose(method: 'mobile_money' | 'cash') {
    setError(null);
    try {
      await pay.mutateAsync(method === 'cash' ? { method } : { method, phone: phone.trim() || undefined });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (bill.paidAt) {
    return (
      <Notice
        tone="success"
        title={`Paid ${amount}${bill.method === 'mobile_money' ? ' in the app' : ' in cash'}`}
        body={
          payment?.status === 'successful' ? `Reference ${payment.reference}.` : `${business} confirmed your payment.`
        }
      />
    );
  }

  const approving = payment?.status === 'pending';

  return (
    <Card style={{ gap: space.md }}>
      <View style={{ gap: 2 }}>
        <Text variant="micro" color={colors.muted}>
          YOUR BILL
        </Text>
        <Row justify="space-between" align="flex-end">
          <Text variant="title">{amount}</Text>
          <Text variant="caption" color={colors.muted}>
            from {business}
          </Text>
        </Row>
      </View>
      {bill.lines.length > 1 ? <PriceLines lines={bill.lines} currency={request.currency} /> : null}

      {approving ? (
        <Row gap={space.md}>
          <ActivityIndicator color={colors.brand} />
          <Text variant="caption" color={colors.inkSoft} style={{ flex: 1 }}>
            Approve the payment on {formatPhone(payment.phone)} with your mobile money PIN.
          </Text>
        </Row>
      ) : bill.method === 'cash' ? (
        <Notice
          tone="info"
          title={`Pay ${business} ${amount} in cash`}
          body="They confirm in their app once they have it. You can still pay in the app instead."
        />
      ) : payment?.status === 'failed' ? (
        <Notice tone="danger" title="The payment did not go through" body={payment.failureReason} />
      ) : (
        <Text variant="caption" color={colors.muted}>
          Check the amount matches what you agreed before you pay.
        </Text>
      )}

      {approving ? null : (
        <>
          <PayerPhone value={phone} onChange={setPhone} />
          {error ? <Notice tone="danger" title={error} /> : null}
          <Button
            title={`Pay ${amount} with mobile money`}
            icon="phone-portrait-outline"
            loading={pay.isPending && pay.variables?.method === 'mobile_money'}
            disabled={pay.isPending}
            onPress={() => void choose('mobile_money')}
          />
          {bill.method !== 'cash' ? (
            <Button
              title="I’ll pay in cash"
              icon="cash-outline"
              variant="secondary"
              loading={pay.isPending && pay.variables?.method === 'cash'}
              disabled={pay.isPending}
              onPress={() => void choose('cash')}
            />
          ) : null}
        </>
      )}
    </Card>
  );
}

function StatusHeader({ request, approachMeters }: { request: ServiceRequestDTO; approachMeters: number | null }) {
  const showEta = (request.status === 'accepted' || request.status === 'en_route') && approachMeters !== null;
  return (
    <View style={{ gap: space.xs }}>
      <Pill label={jobTitle(request.job, request.issue)} tone={STATUS_TONE[request.status]} />
      <Text variant="title">{customerStatusLabel(request.status, request.service, !!request.requestedProvider)}</Text>
      {showEta ? (
        <Text color={colors.muted}>
          About <Text variant="bodyStrong">{formatEta(approachMeters!)}</Text> away · {formatDistance(approachMeters!)}
        </Text>
      ) : null}
    </View>
  );
}

function Searching({ request }: { request: ServiceRequestDTO }) {
  const kind = SERVICE_KIND_CONFIG[request.service];
  return (
    <Card style={{ gap: space.lg }}>
      <View style={{ alignItems: 'center' }}>
        <Pulse size={132}>
          <View style={styles.searchBadge}>
            <ServiceIcon name={kind.icon} size={30} color="#fff" />
          </View>
        </Pulse>
      </View>
      <Text color={colors.inkSoft} align="center">
        {request.requestedProvider
          ? `Waiting for ${request.requestedProvider.businessName} to accept your order.`
          : `We’re asking verified ${kind.label.toLowerCase()} providers closest to you. Most requests are picked up within two minutes.`}
      </Text>
      {request.customerFee ? (
        <Text variant="caption" color={colors.muted}>
          You will be asked to approve the {formatMoney(request.customerFee.amount, request.currency)} service fee when
          a mechanic accepts. Nothing is charged if nobody does.
        </Text>
      ) : null}
      <CancelButton id={request.id} />
    </Card>
  );
}

function ProviderCard({ request }: { request: ServiceRequestDTO }) {
  const p = request.provider!;
  const phone = p.contactPhone;
  return (
    <Card style={{ gap: space.lg }}>
      <Row gap={space.md}>
        {p.photoUrl ? (
          <Image source={{ uri: p.photoUrl }} style={styles.photo} accessibilityIgnoresInvertColors />
        ) : (
          <Avatar name={p.businessName} size={56} />
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="heading" numberOfLines={1}>
            {p.businessName}
          </Text>
          <Text variant="caption" color={colors.muted}>
            {PROVIDER_TYPE_CONFIG[p.type].label}
          </Text>
          <Row gap={space.sm}>
            <Stars value={p.ratingAvg} size={12} />
            <Text variant="caption" color={colors.muted}>
              {p.ratingAvg.toFixed(1)} · {p.jobsCompleted} jobs
            </Text>
          </Row>
        </View>
        {p.verified ? <VerifiedBadge /> : null}
      </Row>
      {phone && request.status !== 'completed' ? (
        <Row gap={space.sm}>
          <Button title="Call" icon="call" size="md" style={{ flex: 1 }} onPress={() => callNumber(phone)} />
          <Button
            title="WhatsApp"
            icon="logo-whatsapp"
            size="md"
            variant="secondary"
            style={{ flex: 1 }}
            onPress={() => openWhatsApp(phone, `Hi, this is about Okoa request ${request.code}.`)}
          />
        </Row>
      ) : null}
    </Card>
  );
}

function Completed({ request }: { request: ServiceRequestDTO }) {
  const rate = useRateRequest(request.id);
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState('');
  const amount = request.finalAmount ?? request.quote?.amount;
  const inApp = request.bill?.method === 'mobile_money';

  return (
    <Card style={{ gap: space.lg }}>
      {amount ? (
        <Row justify="space-between">
          <Text color={colors.muted}>{inApp ? 'Paid in the app' : 'Paid in cash'}</Text>
          <Text variant="heading">{formatMoney(amount, request.currency)}</Text>
        </Row>
      ) : null}
      {request.customerFee?.payment?.status === 'successful' ? (
        <Row justify="space-between">
          <Text variant="caption" color={colors.muted}>
            Okoa service fee
          </Text>
          <Text variant="caption" color={colors.inkSoft}>
            {formatMoney(request.customerFee.amount, request.currency)}
          </Text>
        </Row>
      ) : null}
      <Divider />
      {request.rating ? (
        <View style={{ alignItems: 'center', gap: space.sm }}>
          <Text variant="bodyStrong">Thanks for your rating</Text>
          <Stars value={request.rating.score} size={22} />
        </View>
      ) : (
        <View style={{ gap: space.md }}>
          <Text variant="heading" align="center">
            How was {request.provider?.businessName ?? 'your provider'}?
          </Text>
          <StarInput value={score} onChange={setScore} />
          {score > 0 ? (
            <>
              <TextField
                value={comment}
                onChangeText={setComment}
                placeholder={score >= 4 ? 'What went well?' : 'What could have been better?'}
                multiline
                maxLength={500}
              />
              <Button
                title="Submit rating"
                loading={rate.isPending}
                onPress={() =>
                  rate
                    .mutateAsync({ score, comment: comment.trim() || null })
                    .catch((err) => notify('Could not save rating', errorMessage(err)))
                }
              />
            </>
          ) : null}
        </View>
      )}
    </Card>
  );
}

function Ended({ request }: { request: ServiceRequestDTO }) {
  const expired = request.status === 'expired';
  const station = expired ? request.requestedProvider : null;
  const directoryType =
    request.service === 'tow' ? 'tow_operator' : request.service === 'fuel' ? 'fuel_station' : 'mechanic';
  const fee = request.customerFee?.payment;
  const refunded = fee && (fee.status === 'refunded' || fee.status === 'refund_due');
  return (
    <View style={{ gap: space.md }}>
      <Notice
        tone={expired ? 'warning' : 'neutral'}
        title={
          station
            ? `${station.businessName} could not take your order`
            : expired
              ? 'Nobody nearby could take this request'
              : 'This request was cancelled'
        }
        body={
          station
            ? 'Choose another station nearby. Nothing has been charged.'
            : expired
              ? 'You can try again, or call one of the trusted businesses near you directly.'
              : request.cancelReason
        }
      />
      {refunded ? (
        <Notice
          tone="info"
          title={`Your ${formatMoney(fee.amount, fee.currency)} service fee ${fee.status === 'refunded' ? 'was refunded' : 'is being refunded'}`}
          body={fee.status === 'refund_due' ? 'It goes back to the number you paid from, usually within a day.' : null}
        />
      ) : null}
      <Button
        title={station ? 'Choose another station' : 'Try again'}
        onPress={() => router.replace({ pathname: '/request/new', params: { service: request.service } })}
      />
      <Button
        title="Call a trusted business"
        variant="secondary"
        onPress={() => router.push(`/places/${directoryType}`)}
      />
    </View>
  );
}

function Details({ request }: { request: ServiceRequestDTO }) {
  const rows: [string, string][] = [];
  if (request.issue) rows.push(['Problem', ISSUE_LABEL[request.issue]]);
  if (request.fuel) rows.push(['Fuel', `${request.fuel.litres} L ${request.fuel.fuelType}`]);
  if (request.vehicle)
    rows.push(['Vehicle', `${request.vehicle.make} ${request.vehicle.model} · ${request.vehicle.plate}`]);
  if (request.pickup.address) rows.push(['Pickup', request.pickup.address]);
  if (request.dropoff) rows.push(['Drop-off', request.dropoff.address ?? 'Pinned location']);
  if (request.notes) rows.push(['Notes', request.notes]);
  if (request.status !== 'completed') {
    if (request.quote) {
      rows.push([
        'Price',
        request.quote.mode === 'fixed'
          ? `${formatMoney(request.quote.amount, request.quote.currency)}, fixed`
          : `Diagnosis ${formatMoney(request.quote.amount, request.quote.currency)}, repair agreed on site`,
      ]);
    } else if (request.estimate) {
      const range = formatPriceRange(request.estimate);
      rows.push(['Price', request.estimate.mode === 'fixed' ? `About ${range}` : `Diagnosis about ${range}`]);
    }
  }

  return (
    <Card style={{ gap: space.md }}>
      {rows.map(([label, value]) => (
        <Row key={label} align="flex-start" gap={space.lg}>
          <Text variant="caption" color={colors.muted} style={{ width: 72 }}>
            {label}
          </Text>
          <Text variant="body" style={{ flex: 1 }}>
            {value}
          </Text>
        </Row>
      ))}
    </Card>
  );
}

function CancelButton({ id }: { id: string }) {
  const cancel = useCancelRequest(id);
  return (
    <Button
      title="Cancel request"
      variant="danger"
      loading={cancel.isPending}
      onPress={async () => {
        const ok = await confirm({
          title: 'Cancel this request?',
          message: 'The provider will be told you no longer need help.',
          action: 'Cancel request',
          keep: 'Keep it',
          destructive: true,
        });
        if (ok) cancel.mutateAsync(null).catch((err) => notify('Could not cancel', errorMessage(err)));
      }}
    />
  );
}

const styles = StyleSheet.create({
  searchBadge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
  photo: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.canvas },
  feeRow: {
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
});
