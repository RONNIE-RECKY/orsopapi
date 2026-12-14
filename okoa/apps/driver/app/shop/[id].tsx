import {
  ApiError,
  Button,
  callNumber,
  Card,
  Chip,
  colors,
  describeLocation,
  errorMessage,
  IconBadge,
  Map,
  Notice,
  openDirections,
  Pill,
  PriceLines,
  radius,
  Row,
  Screen,
  SectionTitle,
  Segmented,
  space,
  Stars,
  Stepper,
  Text,
  TextField,
  useCurrentLocation,
  VerifiedBadge,
} from '@okoa/mobile';
import {
  CATEGORY_CONFIG,
  distanceMeters,
  formatDistance,
  formatMoney,
  fulfilmentLabel,
  MAX_ORDER_QUANTITY,
  type Fulfilment,
  type LatLng,
  type SettlementMethod,
  type ShopItemDTO,
} from '@okoa/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Switch, View } from 'react-native';
import { usePlaceOrder, useShopItem, useVehicles } from '@/api';
import { itemDetails } from '@/components/ShopItemCard';

export default function ShopItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const here = useCurrentLocation();
  const { data: item, error } = useShopItem(id, here.location);

  if (!item) {
    return (
      <View style={styles.center}>
        {error ? <Text color={colors.muted}>{errorMessage(error)}</Text> : <ActivityIndicator color={colors.brand} />}
      </View>
    );
  }
  return <ItemView item={item} here={here.location} />;
}

function ItemView({ item, here }: { item: ShopItemDTO; here: LatLng | null }) {
  const shop = item.provider;
  const category = CATEGORY_CONFIG[item.category];
  const isPart = item.kind === 'part';
  const canDeliver = shop.deliveryFee !== null;
  const maxQuantity = Math.max(1, Math.min(item.stock ?? MAX_ORDER_QUANTITY, MAX_ORDER_QUANTITY));

  const vehicles = useVehicles();
  const order = usePlaceOrder();
  const [quantity, setQuantity] = useState(1);
  const [fitting, setFitting] = useState(false);
  const [payment, setPayment] = useState<SettlementMethod>('mobile_money');
  const [fulfilment, setFulfilment] = useState<Fulfilment>('pickup');
  const [delivery, setDelivery] = useState<LatLng | null>(null);
  const [deliveryAddress, setDeliveryAddress] = useState<string | null>(null);
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const geocodeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (here && !delivery) setDelivery(here);
  }, [here, delivery]);

  useEffect(() => {
    const preferred = vehicles.data?.find((v) => v.isDefault) ?? vehicles.data?.[0];
    if (preferred && !vehicleId) setVehicleId(preferred.id);
  }, [vehicles.data, vehicleId]);

  function onDeliveryMoved(center: LatLng) {
    setDelivery(center);
    if (geocodeTimer.current) clearTimeout(geocodeTimer.current);
    geocodeTimer.current = setTimeout(async () => setDeliveryAddress(await describeLocation(center)), 600);
  }

  const delivering = fulfilment === 'delivery';
  const deliveryFee = delivering ? (shop.deliveryFee ?? 0) : 0;
  const canFit = isPart && item.fittingPrice !== null;
  const fittingTotal = canFit && fitting ? item.fittingPrice! * quantity : 0;
  const subtotal = item.price * quantity;
  const total = subtotal + fittingTotal + deliveryFee;
  const tooFar =
    delivering && delivery ? distanceMeters(shop.location, delivery) > shop.deliveryRadiusKm * 1000 : false;
  const ready = item.inStock && (!delivering || (!!delivery && !tooFar));

  async function submit() {
    setError(null);
    const vehicle = vehicles.data?.find((v) => v.id === vehicleId);
    try {
      const placed = await order.mutateAsync({
        lines: [{ itemId: item.id, quantity, fitting: canFit && fitting }],
        fulfilment,
        payment,
        delivery: delivering && delivery ? { location: delivery, address: deliveryAddress } : null,
        vehicle: vehicle
          ? {
              make: vehicle.make,
              model: vehicle.model,
              plate: vehicle.plate,
              color: vehicle.color,
              vehicleClass: vehicle.vehicleClass,
            }
          : null,
        notes: notes.trim() || null,
      });
      router.replace(`/order/${placed.id}`);
    } catch (err) {
      if (ApiError.isCode(err, 'payments_unavailable')) setPayment('cash');
      setError(errorMessage(err));
    }
  }

  return (
    <Screen
      padded={false}
      footer={
        <Button
          title={
            item.inStock
              ? `${payment === 'mobile_money' ? 'Pay' : 'Order'} · ${formatMoney(total, item.currency)}`
              : 'Out of stock'
          }
          onPress={submit}
          loading={order.isPending}
          disabled={!ready}
        />
      }
    >
      <Stack.Screen options={{ title: category.label }} />
      {item.photoUrl ? (
        <Image source={{ uri: item.photoUrl }} style={styles.hero} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[styles.hero, styles.heroEmpty]}>
          <IconBadge glyph={category.icon} size={88} />
        </View>
      )}

      <View style={{ padding: space.lg, gap: space.xl }}>
        <View style={{ gap: space.xs }}>
          <Text variant="title">{item.name}</Text>
          {itemDetails(item) ? <Text color={colors.muted}>{itemDetails(item)}</Text> : null}
          <Row justify="space-between" style={{ marginTop: space.xs }}>
            <Text variant="title" color={colors.brand}>
              {formatMoney(item.price, item.currency)}
            </Text>
            {canFit ? (
              <Text variant="caption" color={colors.muted}>
                {item.fittingPrice ? `Fitting ${formatMoney(item.fittingPrice, item.currency)}` : 'Free fitting'}
              </Text>
            ) : null}
            {!item.inStock ? (
              <Pill label="Out of stock" tone="warning" />
            ) : isPart && item.stock !== null && item.stock <= 3 ? (
              <Pill label={`Only ${item.stock} left`} tone="warning" />
            ) : null}
          </Row>
          {item.vehicleFit ? <Text color={colors.inkSoft}>Fits {item.vehicleFit}</Text> : null}
          {item.description ? (
            <Text color={colors.inkSoft} style={{ marginTop: space.xs }}>
              {item.description}
            </Text>
          ) : null}
        </View>

        <ShopCard item={item} />

        {item.inStock ? (
          <>
            {isPart ? (
              <View>
                <SectionTitle>Quantity</SectionTitle>
                <Stepper value={quantity} onChange={setQuantity} min={1} max={maxQuantity} />
              </View>
            ) : null}

            {canFit ? (
              <Card>
                <Row justify="space-between" gap={space.lg}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="bodyStrong">Fit it for me</Text>
                    <Text variant="caption" color={colors.muted}>
                      {item.fittingPrice
                        ? `${formatMoney(item.fittingPrice, item.currency)}${quantity > 1 ? ' each' : ''}, set by ${shop.businessName}.`
                        : 'Free with this part.'}{' '}
                      {delivering ? 'They fit it where you have it delivered.' : 'They fit it when you come in.'}
                    </Text>
                  </View>
                  <Switch
                    value={fitting}
                    onValueChange={setFitting}
                    trackColor={{ true: colors.brand, false: colors.lineStrong }}
                    thumbColor="#fff"
                    accessibilityLabel="Fit it for me"
                  />
                </Row>
              </Card>
            ) : null}

            <View style={{ gap: space.sm }}>
              <SectionTitle>{isPart ? 'How do you want it?' : 'Where?'}</SectionTitle>
              {canDeliver ? (
                <Segmented<Fulfilment>
                  value={fulfilment}
                  onChange={setFulfilment}
                  options={[
                    { value: 'pickup', label: fulfilmentLabel('pickup', item.kind) },
                    { value: 'delivery', label: fulfilmentLabel('delivery', item.kind) },
                  ]}
                />
              ) : (
                <Text variant="caption" color={colors.muted}>
                  {isPart
                    ? 'This shop only offers collection.'
                    : 'This service is done at the business. Book and drive in at a time that suits you both.'}
                </Text>
              )}
              {delivering ? (
                <Card padded={false} style={{ overflow: 'hidden' }}>
                  <Map style={styles.map} center={delivery ?? here} pickMode onCenterChange={onDeliveryMoved} />
                  <View style={{ padding: space.md, gap: 2 }}>
                    <Text variant="bodyStrong" numberOfLines={2}>
                      {deliveryAddress ?? (delivery ? 'Pinned location' : 'Finding your location…')}
                    </Text>
                    <Text variant="caption" color={colors.muted}>
                      Move the map to where {isPart ? 'it should be delivered' : 'the car will be'}.
                    </Text>
                  </View>
                </Card>
              ) : null}
              {tooFar ? (
                <Notice
                  tone="warning"
                  title={`${shop.businessName} delivers within ${shop.deliveryRadiusKm} km`}
                  body="Choose collection, or pick a closer location."
                />
              ) : null}
            </View>

            {vehicles.data?.length ? (
              <View>
                <SectionTitle>For which vehicle?</SectionTitle>
                <View style={styles.wrap}>
                  {vehicles.data.map((v) => (
                    <Chip
                      key={v.id}
                      icon="car"
                      label={`${v.make} ${v.model} · ${v.plate}`}
                      selected={vehicleId === v.id}
                      onPress={() => setVehicleId(vehicleId === v.id ? null : v.id)}
                    />
                  ))}
                </View>
              </View>
            ) : null}

            <TextField
              label="Note for the shop (optional)"
              value={notes}
              onChangeText={setNotes}
              placeholder={isPart ? 'e.g. Part number, or when you will collect' : 'e.g. Preferred day and time'}
              multiline
              maxLength={500}
            />

            <View style={{ gap: space.sm }}>
              <SectionTitle>Payment</SectionTitle>
              <Segmented<SettlementMethod>
                value={payment}
                onChange={setPayment}
                options={[
                  { value: 'mobile_money', label: 'Mobile money now' },
                  { value: 'cash', label: delivering ? 'Cash on delivery' : 'Cash at the shop' },
                ]}
              />
            </View>

            <Card style={{ gap: space.md }}>
              <PriceLines
                currency={item.currency}
                lines={[
                  { label: quantity > 1 ? `${item.name} × ${quantity}` : item.name, amount: subtotal },
                  ...(fittingTotal ? [{ label: 'Fitting', amount: fittingTotal }] : []),
                  ...(delivering ? [{ label: 'Delivery', amount: deliveryFee }] : []),
                ]}
                total={total}
              />
              <Text variant="caption" color={colors.muted}>
                {payment === 'mobile_money'
                  ? 'Approve the payment on your phone and the order goes to the shop. If they can’t fill it, you are refunded.'
                  : `The shop confirms your order first. Pay them in cash when you ${
                      delivering ? 'receive it' : isPart ? 'collect it' : 'are served'
                    }.`}{' '}
                Okoa adds no fees for you.
              </Text>
            </Card>
          </>
        ) : (
          <Notice
            tone="warning"
            title="Out of stock"
            body="Call the shop to ask when it will be back, or search for the same part nearby."
          />
        )}

        {error ? <Notice tone="danger" title={error} /> : null}
      </View>
    </Screen>
  );
}

function ShopCard({ item }: { item: ShopItemDTO }) {
  const shop = item.provider;
  return (
    <Card style={{ gap: space.md }}>
      <Row justify="space-between" align="flex-start" gap={space.md}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="heading">{shop.businessName}</Text>
          <Text variant="caption" color={colors.muted}>
            {[shop.address, shop.distanceM !== null ? `${formatDistance(shop.distanceM)} away` : null]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          {shop.openingHours ? (
            <Text variant="caption" color={colors.muted}>
              {shop.openingHours}
            </Text>
          ) : null}
        </View>
        {shop.verified ? <VerifiedBadge /> : null}
      </Row>
      <Row gap={space.sm}>
        <Stars value={shop.ratingAvg} size={12} />
        <Text variant="caption" color={colors.muted}>
          {shop.ratingCount ? `${shop.ratingAvg.toFixed(1)} · ${shop.ratingCount} reviews` : 'New on Okoa'}
        </Text>
      </Row>
      <Row gap={space.sm}>
        {shop.contactPhone ? (
          <Button
            title="Call"
            icon="call"
            size="md"
            variant="secondary"
            style={{ flex: 1 }}
            onPress={() => callNumber(shop.contactPhone!)}
          />
        ) : null}
        <Button
          title="Directions"
          icon="navigate"
          size="md"
          variant="secondary"
          style={{ flex: 1 }}
          onPress={() => void openDirections(shop.location, shop.businessName)}
        />
      </Row>
      <Text
        variant="label"
        color={colors.brand}
        onPress={() => router.push({ pathname: '/shop/store/[id]', params: { id: shop.id, name: shop.businessName } })}
        accessibilityRole="link"
      >
        More from this business
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  hero: { width: '100%', height: 220, backgroundColor: colors.line },
  heroEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  map: { height: 180, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
