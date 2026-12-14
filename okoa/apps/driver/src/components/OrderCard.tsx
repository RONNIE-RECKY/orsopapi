import { Card, colors, Icon, IconBadge, Pill, Row, space, Text, timeAgo, type Tone } from '@okoa/mobile';
import {
  CATEGORY_CONFIG,
  formatMoney,
  isOpenOrder,
  orderStatusLabel,
  type OrderDTO,
  type OrderStatus,
} from '@okoa/shared';
import { router } from 'expo-router';
import { View } from 'react-native';

export const ORDER_TONE: Record<OrderStatus, Tone> = {
  awaiting_payment: 'warning',
  placed: 'warning',
  accepted: 'info',
  ready: 'brand',
  out_for_delivery: 'brand',
  completed: 'success',
  declined: 'danger',
  cancelled: 'neutral',
};

export function OrderCard({ order, highlight }: { order: OrderDTO; highlight?: boolean }) {
  const open = isOpenOrder(order.status);
  const first = order.lines[0]!;
  const title = order.lines.length > 1 ? `${first.name} and ${order.lines.length - 1} more` : first.name;
  const glyph = first.kind === 'service' ? CATEGORY_CONFIG.servicing.icon : 'package-variant-closed';

  return (
    <Card
      onPress={() => router.push(`/order/${order.id}`)}
      style={highlight ? { borderColor: colors.brand, borderWidth: 1.5 } : undefined}
    >
      <Row gap={space.md} align="flex-start">
        <IconBadge
          glyph={glyph}
          color={open ? colors.brand : colors.inkSoft}
          background={open ? colors.brandSoft : colors.canvas}
        />
        <View style={{ flex: 1, gap: 4 }}>
          <Row justify="space-between" gap={space.sm}>
            <Text variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
              {title}
            </Text>
            <Text variant="label" color={colors.inkSoft}>
              {formatMoney(order.total, order.currency)}
            </Text>
          </Row>
          <Text variant="caption" color={colors.muted} numberOfLines={1}>
            {order.provider.businessName} · {timeAgo(order.createdAt)}
          </Text>
          <Row justify="space-between" style={{ marginTop: 4 }}>
            <Pill label={orderStatusLabel(order.status, order.fulfilment)} tone={ORDER_TONE[order.status]} />
            {open ? <Icon name="chevron-forward" size={18} color={colors.subtle} /> : null}
          </Row>
        </View>
      </Row>
    </Card>
  );
}
