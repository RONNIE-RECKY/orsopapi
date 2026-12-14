import { Button, Card, colors, IconBadge, PriceLines, radius, Row, space, Text } from '@okoa/mobile';
import {
  formatDistance,
  formatEta,
  formatMoney,
  JOB_TYPE_CONFIG,
  jobTitle,
  ROAD_DISTANCE_FACTOR,
  type OfferDTO,
  type Quote,
} from '@okoa/shared';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNow } from '@/hooks/useNow';

/** Matches the API's default offer window; only used to scale the countdown bar. */
const OFFER_WINDOW_MS = 45_000;

export function OfferCard({
  offer,
  onAccept,
  onDecline,
  onExpire,
  accepting,
}: {
  offer: OfferDTO;
  onAccept: () => void;
  onDecline: () => void;
  onExpire: () => void;
  accepting: boolean;
}) {
  const now = useNow();
  const remainingMs = Math.max(0, new Date(offer.expiresAt).getTime() - now);
  const seconds = Math.ceil(remainingMs / 1000);
  const { request } = offer;
  const job = JOB_TYPE_CONFIG[request.job];
  const roadMeters = offer.distanceM * ROAD_DISTANCE_FACTOR;

  useEffect(() => {
    if (remainingMs === 0) onExpire();
  }, [remainingMs, onExpire]);

  const title = jobTitle(request.job, request.issue);
  const details: [string, string][] = [['Pickup', request.pickup.address ?? 'Pinned on the map']];
  if (request.dropoff) details.push(['Drop-off', request.dropoff.address ?? 'Pinned on the map']);
  if (request.fuel) details.push(['Order', `${request.fuel.litres} L of ${request.fuel.fuelType}`]);
  if (request.vehicle) {
    details.push(['Vehicle', `${request.vehicle.make} ${request.vehicle.model} · ${request.vehicle.plate}`]);
  }
  if (request.notes) details.push(['Notes', request.notes]);

  return (
    <Card style={styles.card}>
      <View style={styles.track}>
        <View
          style={[
            styles.bar,
            { width: `${Math.min(100, (remainingMs / OFFER_WINDOW_MS) * 100)}%` },
            seconds <= 10 && { backgroundColor: colors.danger },
          ]}
        />
      </View>

      <Row gap={space.md} align="flex-start">
        <IconBadge glyph={job.icon} size={48} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="micro" color={colors.brandPressed}>
            NEW JOB
          </Text>
          <Text variant="heading">{title}</Text>
          <Text variant="caption" color={colors.muted}>
            {formatDistance(roadMeters)} away · about {formatEta(roadMeters)}
          </Text>
        </View>
        <View style={styles.timer}>
          <Text variant="heading" color={seconds <= 10 ? colors.danger : colors.ink}>
            {seconds}s
          </Text>
        </View>
      </Row>

      <View style={{ gap: space.sm }}>
        {details.map(([label, value]) => (
          <Detail key={label} label={label} value={value} />
        ))}
      </View>

      <QuoteBox quote={offer.quote} />

      {offer.pairingFee ? (
        <Text variant="caption" color={colors.muted}>
          Accepting adds Okoa’s {formatMoney(offer.pairingFee, offer.quote.currency)} pairing fee to your account. There
          is no fee on the repair price you agree.
        </Text>
      ) : null}

      <Row gap={space.sm}>
        <Button title="Decline" variant="secondary" size="md" style={{ flex: 1 }} onPress={onDecline} />
        <Button title="Accept job" size="md" style={{ flex: 2 }} onPress={onAccept} loading={accepting} />
      </Row>
    </Card>
  );
}

/** What the provider will be paid, from their own prices. */
export function QuoteBox({ quote, locked }: { quote: Quote; locked?: boolean }) {
  const fixed = quote.mode === 'fixed';
  return (
    <View style={styles.quote}>
      <Row justify="space-between" align="flex-end">
        <View style={{ gap: 2 }}>
          <Text variant="micro" color={colors.muted}>
            {fixed ? (locked ? 'AGREED PRICE' : 'YOUR PRICE') : 'YOUR DIAGNOSIS FEE'}
          </Text>
          <Text variant="title">{formatMoney(quote.amount, quote.currency)}</Text>
        </View>
        <Text variant="caption" color={colors.muted}>
          {fixed ? 'Fixed' : 'Plus the repair'}
        </Text>
      </Row>
      {fixed && quote.lines.length > 1 ? <PriceLines lines={quote.lines} currency={quote.currency} /> : null}
      <Text variant="caption" color={colors.muted}>
        {fixed
          ? 'From your price list. The customer was shown this price and pays it in the app or in cash.'
          : 'Find the fault, agree the repair price with the customer, then bill it from the job screen on top of this fee.'}
      </Text>
    </View>
  );
}

function Detail({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <Row align="flex-start" gap={space.md}>
      <Text variant="caption" color={colors.muted} style={{ width: 64 }}>
        {label}
      </Text>
      <Text variant={strong ? 'bodyStrong' : 'body'} style={{ flex: 1 }} numberOfLines={3}>
        {value}
      </Text>
    </Row>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.lg, borderWidth: 1.5, borderColor: colors.brand, overflow: 'hidden', paddingTop: space.xl },
  track: { position: 'absolute', top: 0, left: 0, right: 0, height: 4, backgroundColor: colors.brandSoft },
  bar: { height: 4, backgroundColor: colors.brand },
  quote: { gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.canvas },
  timer: {
    minWidth: 52,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.canvas,
    alignItems: 'center',
  },
});
