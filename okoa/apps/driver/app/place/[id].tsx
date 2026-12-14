import {
  Button,
  callNumber,
  Card,
  colors,
  Divider,
  Icon,
  Map,
  openDirections,
  openWhatsApp,
  Pill,
  Row,
  Screen,
  SectionTitle,
  space,
  Stars,
  Text,
  timeAgo,
  useCurrentLocation,
  VerifiedBadge,
} from '@okoa/mobile';
import {
  formatDistance,
  formatMoney,
  hasRate,
  PROVIDER_RATE_KEYS,
  PROVIDER_TYPE_CONFIG,
  RATE_FIELD_CONFIG,
  type FuelType,
  type ServiceKind,
} from '@okoa/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { usePlace } from '@/api';

const DISPATCH_SERVICE: Partial<Record<string, ServiceKind>> = {
  mechanic: 'mechanic',
  tyre_service: 'mechanic',
  auto_electrician: 'mechanic',
  tow_operator: 'tow',
  fuel_station: 'fuel',
};

export default function PlaceDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const here = useCurrentLocation();
  const { data: place, isLoading } = usePlace(id, here.location);

  if (isLoading || !place) {
    return <ActivityIndicator style={{ flex: 1 }} color={colors.brand} />;
  }

  const config = PROVIDER_TYPE_CONFIG[place.type];
  const service = DISPATCH_SERVICE[place.type];
  const phone = place.contactPhone;
  const prices = PROVIDER_RATE_KEYS[place.type].filter((k) => hasRate(place.rates, k));

  return (
    <Screen padded={false}>
      <Stack.Screen options={{ title: place.businessName }} />
      <Map
        style={{ height: 180 }}
        center={place.location}
        markers={[{ id: place.id, coordinate: place.location, kind: 'place' }]}
      />
      <View style={{ padding: space.lg, gap: space.lg }}>
        <View style={{ gap: space.xs }}>
          <Row justify="space-between">
            <Pill label={config.label} tone="neutral" />
            {place.isOnline && place.offersMobileService ? <Pill label="Available now" tone="success" /> : null}
          </Row>
          <Text variant="title">{place.businessName}</Text>
          <Row gap={space.sm}>
            <Stars value={place.ratingAvg} />
            <Text variant="caption" color={colors.muted}>
              {place.ratingAvg.toFixed(1)} · {place.ratingCount} reviews · {place.jobsCompleted} jobs
            </Text>
          </Row>
          {place.verified ? <VerifiedBadge /> : null}
        </View>

        <Row gap={space.sm}>
          {phone ? (
            <Button title="Call" icon="call" size="md" style={{ flex: 1 }} onPress={() => callNumber(phone)} />
          ) : null}
          {place.whatsapp ? (
            <Button
              title="WhatsApp"
              icon="logo-whatsapp"
              size="md"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={() => openWhatsApp(place.whatsapp!, 'Hi, I found you on Okoa.')}
            />
          ) : null}
          <Button
            title="Directions"
            icon="navigate"
            size="md"
            variant="secondary"
            style={{ flex: 1 }}
            onPress={() => openDirections(place.location, place.businessName)}
          />
        </Row>

        {service && place.offersMobileService ? (
          <Button
            title="Request roadside help instead"
            variant="dark"
            icon="flash"
            onPress={() => router.push({ pathname: '/request/new', params: { service } })}
          />
        ) : null}

        <Card style={{ gap: space.md }}>
          {place.address ? (
            <Info label="Address" value={`${place.address} · ${formatDistance(place.distanceM)} away`} />
          ) : null}
          {place.openingHours ? <Info label="Hours" value={place.openingHours} /> : null}
          {place.description ? <Info label="About" value={place.description} /> : null}
          {place.fuelPrices
            ? Object.entries(place.fuelPrices).map(([fuel, price]) => (
                <Info
                  key={fuel}
                  label={fuel[0]!.toUpperCase() + fuel.slice(1)}
                  value={
                    place.fuelOutOfStock.includes(fuel as FuelType)
                      ? `${formatMoney(price!)} / litre · out of stock`
                      : `${formatMoney(price!)} / litre`
                  }
                />
              ))
            : null}
        </Card>

        {prices.length ? (
          <View>
            <SectionTitle>Prices</SectionTitle>
            <Card style={{ gap: space.md }}>
              {prices.map((key) => {
                const field = RATE_FIELD_CONFIG[key];
                return (
                  <Row key={key} justify="space-between" gap={space.md}>
                    <Text color={colors.inkSoft} style={{ flex: 1 }}>
                      {field.label}
                    </Text>
                    <Text variant="bodyStrong">
                      {formatMoney(place.rates[key]!)}
                      {field.unit ? ` ${field.unit}` : ''}
                    </Text>
                  </Row>
                );
              })}
              <Text variant="caption" color={colors.muted}>
                Set by the business.{' '}
                {place.rates.diagnosis
                  ? 'The diagnosis fee covers coming to you and finding the fault; the repair is agreed with you after.'
                  : 'Repairs are priced after diagnosis and agreed with you first.'}
              </Text>
            </Card>
          </View>
        ) : null}

        {place.catalogCount ? (
          <Card
            onPress={() =>
              router.push({ pathname: '/shop/store/[id]', params: { id: place.id, name: place.businessName } })
            }
          >
            <Row gap={space.md}>
              <Icon name="pricetags-outline" size={22} color={colors.brand} />
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">Shop parts and services</Text>
                <Text variant="caption" color={colors.muted}>
                  {place.catalogCount === 1 ? '1 item' : `${place.catalogCount} items`} with prices, order in the app
                </Text>
              </View>
              <Icon name="chevron-forward" size={18} color={colors.subtle} />
            </Row>
          </Card>
        ) : null}

        {place.services.length ? (
          <View>
            <SectionTitle>Services</SectionTitle>
            <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
              {place.services.map((s) => (
                <Pill key={s} label={s} tone="brand" />
              ))}
            </Row>
          </View>
        ) : null}

        <View>
          <SectionTitle>{`Reviews (${place.ratingCount})`}</SectionTitle>
          <Card padded={false}>
            {place.reviews.length === 0 ? (
              <Text color={colors.muted} style={{ padding: space.lg }}>
                No written reviews yet.
              </Text>
            ) : (
              place.reviews.map((r, i) => (
                <View key={r.id}>
                  {i > 0 ? <Divider inset={space.lg} /> : null}
                  <View style={{ padding: space.lg, gap: 4 }}>
                    <Row justify="space-between">
                      <Text variant="bodyStrong">{r.authorName}</Text>
                      <Text variant="caption" color={colors.muted}>
                        {timeAgo(r.createdAt)}
                      </Text>
                    </Row>
                    <Stars value={r.score} size={12} />
                    {r.comment ? <Text color={colors.inkSoft}>{r.comment}</Text> : null}
                  </View>
                </View>
              ))
            )}
          </Card>
        </View>
      </View>
    </Screen>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <Row align="flex-start" gap={space.lg}>
      <Text variant="caption" color={colors.muted} style={{ width: 64 }}>
        {label}
      </Text>
      <Text style={{ flex: 1 }}>{value}</Text>
    </Row>
  );
}
