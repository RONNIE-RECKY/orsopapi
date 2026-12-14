import { Card, colors, Icon, IconBadge, Pill, Row, space, Text, timeAgo, type Tone } from '@okoa/mobile';
import { formatMoney, isOpenOrder, providerOrderStatusLabel, type OrderDTO, type OrderStatus } from '@okoa/shared';
import { router } from 'expo-router';
import { View } from 'react-native';

export const ORDER_STATUS_TONE: Record<OrderStatus, Tone> = {
  awaiting_payment: 'neutral',
  placed: 'warning',
  accepted: 'info',
  ready: 'brand',
  out_for_delivery: 'brand',
  completed: 'success',
  declined: 'neutral',
  cancelled: 'neutral',
};

/** "Brake pads × 2, Oil filter and 1 more" */
export function orderItemsSummary(order: Pick<OrderDTO, 'lines'>): string {
  const names = order.lines.map((l) => (l.quantity > 1 ? `${l.name} × ${l.quantity}` : l.name));
  if (names.length <= 2) return names.join(', ');
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

export function OrderCard({ order }: { order: OrderDTO }) {
  const open = isOpenOrder(order.status);
  const isNew = order.status === 'placed';
  const subtitle = [
    order.customer?.name,
    order.fulfilment === 'delivery' ? 'Delivery' : 'Pickup',
    timeAgo(order.createdAt),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card
      onPress={() => router.push(`/order/${order.id}`)}
      style={isNew ? { borderColor: colors.warning, borderWidth: 1.5 } : undefined}
    >
      <Row gap={space.md}>
        <IconBadge
          glyph={order.fulfilment === 'delivery' ? 'truck-delivery-outline' : 'storefront-outline'}
          color={open ? colors.brand : colors.inkSoft}
          background={open ? colors.brandSoft : colors.canvas}
        />
        <View style={{ flex: 1, gap: 2 }}>
          <Row justify="space-between">
            <Text variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
              {orderItemsSummary(order)}
            </Text>
            <Text variant="bodyStrong" color={order.status === 'completed' ? colors.ink : colors.muted}>
              {formatMoney(order.total, order.currency)}
            </Text>
          </Row>
          <Text variant="caption" color={colors.muted} numberOfLines={1}>
            {subtitle}
          </Text>
          <Row gap={space.sm} style={{ marginTop: space.xs }}>
            <Pill
              label={providerOrderStatusLabel(order.status, order.fulfilment)}
              tone={ORDER_STATUS_TONE[order.status]}
            />
            {order.paidAt ? <Pill label="Paid" tone="success" icon="checkmark" /> : null}
            <Text variant="caption" color={colors.subtle}>
              {order.code}
            </Text>
          </Row>
        </View>
        {open ? <Icon name="chevron-forward" size={18} color={colors.subtle} /> : null}
      </Row>
    </Card>
  );
}
