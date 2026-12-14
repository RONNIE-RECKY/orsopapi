import { Card, colors, Icon, IconBadge, Pill, radius, Row, space, Text } from '@okoa/mobile';
import {
  CATEGORY_CONFIG,
  formatDistance,
  formatDuration,
  formatMoney,
  PART_CONDITION_LABEL,
  type ShopItemDTO,
} from '@okoa/shared';
import { router } from 'expo-router';
import { Image, StyleSheet, View } from 'react-native';

export function itemDetails(item: Pick<ShopItemDTO, 'kind' | 'brand' | 'condition' | 'durationMinutes'>): string {
  if (item.kind === 'service') return item.durationMinutes ? `About ${formatDuration(item.durationMinutes)}` : '';
  return [item.brand, item.condition ? PART_CONDITION_LABEL[item.condition] : null].filter(Boolean).join(' · ');
}

export function ShopItemCard({ item, showShop = true }: { item: ShopItemDTO; showShop?: boolean }) {
  const category = CATEGORY_CONFIG[item.category];
  const details = itemDetails(item);

  return (
    <Card onPress={() => router.push(`/shop/${item.id}`)}>
      <Row gap={space.md} align="flex-start">
        {item.photoUrl ? (
          <Image source={{ uri: item.photoUrl }} style={styles.photo} accessibilityIgnoresInvertColors />
        ) : (
          <IconBadge glyph={category.icon} size={64} />
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyStrong" numberOfLines={2}>
            {item.name}
          </Text>
          {details ? (
            <Text variant="caption" color={colors.muted} numberOfLines={1}>
              {details}
            </Text>
          ) : null}
          {item.vehicleFit ? (
            <Text variant="caption" color={colors.inkSoft} numberOfLines={1}>
              Fits {item.vehicleFit}
            </Text>
          ) : null}
          <Row justify="space-between" style={{ marginTop: space.xs }}>
            <Text variant="heading">{formatMoney(item.price, item.currency)}</Text>
            {!item.inStock ? (
              <Pill label="Out of stock" tone="warning" />
            ) : item.fittingPrice !== null ? (
              <Text variant="caption" color={colors.muted}>
                {item.fittingPrice ? `+ ${formatMoney(item.fittingPrice, item.currency)} fitted` : 'Free fitting'}
              </Text>
            ) : null}
          </Row>
          {showShop ? (
            <Row gap={4}>
              {item.provider.verified ? <Icon name="shield-checkmark" size={13} color={colors.success} /> : null}
              <Text variant="caption" color={colors.muted} numberOfLines={1} style={{ flexShrink: 1 }}>
                {item.provider.businessName}
                {item.provider.distanceM !== null ? ` · ${formatDistance(item.provider.distanceM)}` : ''}
              </Text>
            </Row>
          ) : null}
        </View>
      </Row>
    </Card>
  );
}

const styles = StyleSheet.create({
  photo: { width: 64, height: 64, borderRadius: radius.md, backgroundColor: colors.line },
});
