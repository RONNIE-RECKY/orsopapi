import {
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
  openWhatsApp,
  Pill,
  PriceLines,
  radius,
  Row,
  sendLocation,
  shadow,
  space,
  StarInput,
  Stars,
  Text,
  TextField,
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
  formatPriceRange,
  isActiveRequest,
  ISSUE_LABEL,
  jobTitle,
  PROVIDER_TYPE_CONFIG,
  SERVICE_KIND_CONFIG,
  type LatLng,
  type ServiceRequestDTO,
} from '@okoa/shared';
import { useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { keys, useCancelRequest, useRateRequest, useServiceRequest } from '@/api';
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
        {assigned && request.quote ? <AgreedPrice request={request} /> : null}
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
          {fixed ? 'AGREED PRICE' : 'CALL-OUT FEE'}
        </Text>
        <Text variant="heading">{formatMoney(quote.amount, quote.currency)}</Text>
      </Row>
      {fixed && quote.lines.length > 1 ? <PriceLines lines={quote.lines} currency={quote.currency} /> : null}
      <Text variant="caption" color={colors.muted}>
        {fixed
          ? 'This price is fixed. Pay the provider directly when the job is done.'
          : 'Covers coming out and finding the fault. The mechanic agrees the repair price with you before starting.'}
      </Text>
    </Card>
  );
}

function StatusHeader({ request, approachMeters }: { request: ServiceRequestDTO; approachMeters: number | null }) {
  const showEta = (request.status === 'accepted' || request.status === 'en_route') && approachMeters !== null;
  return (
    <View style={{ gap: space.xs }}>
      <Pill label={jobTitle(request.job, request.issue)} tone={STATUS_TONE[request.status]} />
      <Text variant="title">{customerStatusLabel(request.status, request.service)}</Text>
      {showEta ? (
        <Text color={colors.muted}>
          About <Text variant="bodyStrong">{formatEta(approachMeters!)}</Text> away · {formatDistance(approachMeters!)}
        </Text>
      ) : null}
    </View>
  );
}

function Searching({ request }: { request: ServiceRequestDTO }) {
  const kind = SERVICE_KIND_CONFIG[request.service].label.toLowerCase();
  return (
    <Card style={{ gap: space.lg }}>
      <Row gap={space.md}>
        <ActivityIndicator color={colors.brand} />
        <Text color={colors.inkSoft} style={{ flex: 1 }}>
          We’re asking verified {kind} providers closest to you. Most requests are picked up within two minutes.
        </Text>
      </Row>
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

  return (
    <Card style={{ gap: space.lg }}>
      {amount ? (
        <Row justify="space-between">
          <Text color={colors.muted}>Amount due to provider</Text>
          <Text variant="heading">{formatMoney(amount, request.currency)}</Text>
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
                    .catch((err) => Alert.alert('Could not save rating', errorMessage(err)))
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
  const directoryType =
    request.service === 'tow' ? 'tow_operator' : request.service === 'fuel' ? 'fuel_station' : 'mechanic';
  return (
    <View style={{ gap: space.md }}>
      <Notice
        tone={expired ? 'warning' : 'neutral'}
        title={expired ? 'Nobody nearby could take this request' : 'This request was cancelled'}
        body={
          expired ? 'You can try again, or call one of the trusted businesses near you directly.' : request.cancelReason
        }
      />
      <Button
        title="Try again"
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
          : `Call-out ${formatMoney(request.quote.amount, request.quote.currency)}, repair agreed on site`,
      ]);
    } else if (request.estimate) {
      const range = formatPriceRange(request.estimate);
      rows.push(['Price', request.estimate.mode === 'fixed' ? `About ${range}` : `Call-out about ${range}`]);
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
      onPress={() =>
        Alert.alert('Cancel this request?', 'The provider will be told you no longer need help.', [
          { text: 'Keep it', style: 'cancel' },
          {
            text: 'Cancel request',
            style: 'destructive',
            onPress: () => cancel.mutateAsync(null).catch((err) => Alert.alert('Could not cancel', errorMessage(err))),
          },
        ])
      }
    />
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
  photo: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.canvas },
});
