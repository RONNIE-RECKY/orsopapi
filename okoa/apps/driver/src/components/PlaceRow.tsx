import { callNumber, colors, Icon, openDirections, Row, space, Stars, Text, VerifiedBadge } from '@okoa/mobile';
import { formatDistance, formatEta, formatMoney, type FuelType, type PlaceDTO } from '@okoa/shared';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

export function PlaceRow({ place }: { place: PlaceDTO }) {
  const prices = place.fuelPrices
    ? Object.entries(place.fuelPrices)
        .map(([fuel, price]) => {
          const name = `${fuel[0]!.toUpperCase()}${fuel.slice(1)}`;
          return place.fuelOutOfStock.includes(fuel as FuelType)
            ? `${name} out of stock`
            : `${name} ${formatMoney(price!)}`;
        })
        .join('  ·  ')
    : place.rates.diagnosis
      ? `Diagnosis ${formatMoney(place.rates.diagnosis)}`
      : null;

  return (
    <Pressable
      onPress={() => router.push(`/place/${place.id}`)}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.canvas }]}
      accessibilityRole="button"
    >
      <View style={{ flex: 1, gap: 4 }}>
        <Row gap={space.sm}>
          <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
            {place.businessName}
          </Text>
          {place.verified ? <VerifiedBadge /> : null}
        </Row>
        <Row gap={6}>
          <Stars value={place.ratingAvg} size={12} />
          <Text variant="caption" color={colors.muted}>
            {place.ratingAvg.toFixed(1)} ({place.ratingCount})
          </Text>
        </Row>
        <Text variant="caption" color={colors.muted} numberOfLines={1}>
          {formatDistance(place.distanceM)} · about {formatEta(place.distanceM)} away
          {place.openingHours ? ` · ${place.openingHours}` : ''}
        </Text>
        {prices ? (
          <Text variant="label" color={colors.success}>
            {prices}
          </Text>
        ) : (
          <Text variant="caption" color={colors.inkSoft} numberOfLines={1}>
            {place.services.slice(0, 3).join(' · ')}
          </Text>
        )}
      </View>
      <View style={{ gap: space.sm }}>
        {place.contactPhone ? (
          <Pressable
            style={styles.action}
            onPress={() => callNumber(place.contactPhone!)}
            accessibilityLabel={`Call ${place.businessName}`}
            hitSlop={4}
          >
            <Icon name="call" size={18} color={colors.brand} />
          </Pressable>
        ) : null}
        <Pressable
          style={styles.action}
          onPress={() => openDirections(place.location, place.businessName)}
          accessibilityLabel={`Directions to ${place.businessName}`}
          hitSlop={4}
        >
          <Icon name="navigate" size={18} color={colors.brand} />
        </Pressable>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    backgroundColor: colors.surface,
  },
  action: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
